# Разбор вакансий: навыки, изменения и закрытие

### Зачем

Сейчас разобранная вакансия навсегда остаётся такой, какой её увидела модель в первый раз: правка на доске не доходит до `vacancies`, снятая с доски вакансия остаётся открытой, а навыки модель вообще не извлекает. После задачи база держит вакансии актуальными: изменённая на доске вакансия разбирается заново в ту же запись, пропавшая закрывается и уходит из выдачи `/vacancies`, вернувшаяся открывается снова, а у каждой новой или переразобранной вакансии есть навыки с пометкой «обязателен / будет плюсом». Заменяет issue #80, #85, #86. Устройство сейчас: `docs/architecture/features/board-polling.md`, `docs/architecture/features/vacancy-parsing.md`.

### Сценарии

- **С1. Навыки.** Дано: модель возвращает навыки TypeScript (обязателен) и Kafka (будет плюсом). Делаю: разбираю строку. Вижу: у вакансии две строки `vacancy_skills` в порядке ответа, у Kafka `required = false`, `skill_id` пустой; поиск по слову `kafka` находит вакансию.
- **С2. Изменённая вакансия разбирается заново.** Дано: разобранная строка доски и её вакансия. Делаю: опрос отдаёт ту же вакансию с другим описанием, потом приходит сообщение очереди. Вижу: после опроса строка `pending` с прежним `vacancy_id`; после разбора — та же вакансия (тот же id) с новыми полями, местами и навыками, вакансий у строки по-прежнему одна.
- **С3. Без изменений — без разбора.** Дано: разобранная строка. Делаю: опрос с тем же ответом доски. Вижу: строка `done`, в очередь ничего не ушло.
- **С4. Упавшая получает второй шанс после правки.** Дано: строка `failed` с `last_error`. Делаю: опрос отдаёт её с изменённым текстом. Вижу: строка `pending`, `last_error` пуст, сообщение в очереди.
- **С5. Новая версия во время разбора.** Дано: разбор строки ещё идёт, а опрос уже записал её новую версию. Делаю: разбор старой версии заканчивается. Вижу: `skipped`, вакансия не изменилась, строка `pending` с новым хешем, а разбор новой версии проходит.
- **С6. Пропавшая закрывается.** Дано: у доски разобранные строки A и B. Делаю: опрос отдаёт только A. Вижу: у строки B `closed_at`, у её вакансии `closed_at` и `closed_reason = gone`; в итоге опроса `closed: 1`.
- **С7. Вернувшаяся открывается.** Дано: С6. Делаю: опрос снова отдаёт B. Вижу: `closed_at` снят и у строки, и у вакансии. Вакансия, закрытая по другой причине (`manual`), не открывается.
- **С8. Сбой опроса ничего не закрывает.** Дано: доска с открытыми строками. Делаю: API доски отвечает 500. Вижу: ни одна строка и вакансия не закрыта.
- **С9. Закрытая неразобранная не разбирается.** Дано: строка `pending` пропала с доски. Делаю: опрос, потом приходит её сообщение. Вижу: строка закрыта, разбор `skipped` без вызова модели, вакансии нет.

### Публичное API

Договор для тестов сценариев: имена, вход и выход — ровно такие. Остальное устройство агент выбирает сам.

- **Пакет `@job-market/boards` снаружи — одно имя `Boards`**: `import { Boards } from '@job-market/boards'`; внутри `Boards.Scheduler`, `Boards.Parser`, `Boards.Queue` и типы `Boards.SchedulerRun`, `Boards.ParseReport`. Перевести вход пакета и его импорты (`apps/web`) на это имя — часть задачи.
- **`Boards.Scheduler.run()`** — один проход крона: берёт до 5 досок, у которых подошло время, опрашивает их и возвращает итог `SchedulerRun` с полями `boards`, `fetched`, `inserted`, `changed`, `closed`, `queued`, `failedBoards`, `polls`. Сбой одной доски не роняет проход: доска попадает в `failedBoards`. Готовый слой — `Boards.Scheduler.layer`, ему нужны только `Boards.Queue` и `DATABASE_URL`; API досок вызывается через `fetch`.
- **`Boards.Parser.parse(providerVacancyId)`** → `'done' | 'failed' | 'skipped'`: разбор одной строки `provider_vacancies` моделью. Готовый слой — `Boards.Parser.layer`, нужны только `DATABASE_URL` и `AI_GATEWAY_API_KEY`; модель вызывается через AI Gateway (`https://ai-gateway.vercel.sh`, Anthropic Messages API, ответ — JSON по схеме полей) через `fetch`. Ответ, который не разбирается по схеме, даёт `failed` и `last_error`.
- **`Boards.Queue`** — сервис с одним методом `send(providerVacancyId, contentHash)`; его реализует приложение, тесты подставляют свой.
- **Навыки в ответе модели** — поле `skills`: массив `{ raw: string, required: boolean }` по порядку текста. Остальные поля ответа модели не меняются.
- Результат проверяется по таблицам базы (схемы Drizzle из `@job-market/database`: `providerVacancies`, `vacancies`, `vacancySkills`, `boards`, `companies`): `provider_vacancies` (`status`, `vacancy_id`, `content_hash`, `closed_at`, `last_error`), `vacancies` (`summary`, `locations`, `closed_at`, `closed_reason`, `search_vector`) и `vacancy_skills` (`position`, `raw`, `required`, `skill_id`).

### Что меняется на схемах

Цвета: 🟩 новое, 🟨 меняется, 🟥 убирается. Жирная стрелка — новая связь, пунктир — убирается. Имена блоков — как в `docs/architecture/map.md`.

#### Карта

```mermaid
flowchart LR
  routeBoards["route cron/api-boards"]
  routeParse["route queues/parse-provider-vacancy"]
  queueLayer["providerVacancyQueueLayer<br/><small>ключ id:content_hash</small>"]
  Scheduler["<b>Scheduler</b><br/><small>run</small>"]
  Fetcher["<b>Fetcher</b><br/><small>run · транзакция опроса</small>"]
  ProviderVacancies["<b>ProviderVacancies</b><br/><small>upsert · closeMissing · load · link · markFailed</small>"]
  Parser["<b>Parser</b><br/><small>parse</small>"]
  Extractor["<b>Extractor</b><br/><small>extract · навыки</small>"]
  Queue["<b>Queue</b><br/><small>send</small>"]
  Vacancies["<b>Vacancies</b><br/><small>… · save · close · reopen</small>"]
  Db["<b>Db</b>"]
  routeBoards --> Scheduler
  Scheduler --> Fetcher
  Fetcher --> ProviderVacancies
  Fetcher ==>|"close, reopen"| Vacancies
  Fetcher --> Queue
  queueLayer -->|"реализует"| Queue
  routeParse --> Parser
  Parser --> ProviderVacancies
  Parser --> Extractor
  Parser -->|"save: новая или обновление"| Vacancies
  ProviderVacancies --> Db
  Vacancies ==>|"save: + INSERT vacancy_skills"| Db
  classDef added fill:#d1fae5,stroke:#059669,color:#111827
  classDef changed fill:#fef3c7,stroke:#d97706,color:#111827
  classDef removed fill:#fee2e2,stroke:#dc2626,color:#111827,stroke-dasharray: 4 3
  class Fetcher,ProviderVacancies,Parser,Extractor,Queue,queueLayer,Vacancies changed
```

#### Фича «Опрос досок вакансий» — `features/board-polling.md` 🟨

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant C as Vercel Cron
  participant R as route cron/api-boards
  participant S as Scheduler
  participant B as Boards
  participant F as Fetcher
  participant P as Greenhouse API или Ashby API
  participant RJ as ProviderVacancies
  participant V as Vacancies
  participant Q as Queue
  participant D as Db
  C->>R: GET /api/cron/api-boards
  alt нет Bearer CRON_SECRET
    R-->>C: 401
  else секрет верный
    R->>+S: Scheduler.run()
    S->>+B: claimDue(5)
    B->>+D: UPDATE boards SET next_run_at += интервал WHERE пора, LIMIT 5
    D-->>-B: строки досок
    B-->>-S: Board[], до 5
    loop каждая доска, до 5 одновременно
      S->>F: run(board)
      F->>F: PROVIDERS[board.provider]
      F->>P: GET все открытые вакансии доски
      alt список прочитан и разобран
        P-->>F: JSON со всеми открытыми вакансиями
        rect rgba(245, 158, 11, 0.2)
          Note over F,D: одна транзакция, открывает Fetcher
          F->>+RJ: upsert(board.id, вакансии)
          RJ->>+D: INSERT ON CONFLICT DO UPDATE, другой хеш — pending
          D-->>-RJ: строки: новая, изменённая, вернувшаяся
          RJ-->>-F: число новых и изменённых, pending, вернувшиеся
        end
        rect rgba(16, 185, 129, 0.2)
          F->>+RJ: closeMissing(board.id, externalId из ответа)
          RJ->>+D: UPDATE SET closed_at WHERE нет в ответе и открыта
          D-->>-RJ: закрытые строки
          RJ-->>-F: вакансии закрытых строк
          F->>+V: close(вакансии, gone)
          V->>D: UPDATE vacancies SET closed_at, closed_reason
          V-->>-F: закрыто
          F->>+V: reopen(вакансии вернувшихся строк)
          V->>D: UPDATE vacancies SET closed_at NULL WHERE reason gone
          V-->>-F: открыто, COMMIT
        end
        loop каждая строка pending, до 10 одновременно
          rect rgba(245, 158, 11, 0.2)
            F->>Q: send(providerVacancyId, contentHash)
          end
          Q-->>F: принято очередью
        end
        rect rgba(245, 158, 11, 0.2)
          F-->>S: fetched, inserted, changed, closed, queued
        end
        S->>S: лог API board polled
      else не 2xx, таймаут 30 с или JSON не по схеме
        P-->>F: ошибка или ответ не по схеме
        F-->>S: BoardFetchError
        S->>S: лог API board poll failed, доска в failedBoards
      end
    end
    S-->>-R: boards, failedBoards, fetched, inserted, changed, closed, queued
    alt ошибка claimDue или сборки рантайма
      R-->>C: 500
    else всё прошло
      R-->>C: 200 JSON с итогами опроса
    end
  end
```

Правила:

- 🟨 **Изменённая на доске вакансия разбирается заново.** Другой `content_hash` у строки `done` или `failed` — строка `pending`, `vacancy_id` сохраняется, `last_error` очищается; тот же хеш — статус и поля разбора прежние. Убирается фраза «Изменённая на доске вакансия заново не разбирается, пропавшие с доски не закрываются».
- 🟨 **Ключ идемпотентности сообщения — `id:content_hash`.** С ключом только по id очередь 24 часа не пропускала бы новую версию уже отправленной строки. В теле сообщения по-прежнему только `{ providerVacancyId }`.
- 🟩 **Пропавшая с доски вакансия закрывается.** Список доски полный (иначе `BoardFetchError`), поэтому открытая строка доски, которой нет в ответе, получает `closed_at`, а её вакансия — `closed_at` и `closed_reason = gone`. Скрытая вакансия Ashby (`isListed: false`) тоже считается пропавшей. Пустой список — тоже полный ответ: закрываются все открытые строки доски.
- 🟩 **Вернувшаяся вакансия открывается.** Закрытая строка снова в ответе — `closed_at` снимается у строки, а у вакансии — только если `closed_reason = gone`; вакансию, закрытую по другой причине, опрос не открывает.
- 🟩 **Закрытие — только после удачного опроса и одной транзакцией.** Запись строк, закрытие и открытие строк и вакансий — одна `Db.transaction` в `Fetcher.run`; при `BoardFetchError` или ошибке записи ничего не закрывается. Сообщения в очередь уходят после `COMMIT`.
- 🟩 **Закрытая строка в очередь не идёт.** `pending` и закрытая строка не отправляется, разбор её пропускает.

#### Фича «Разбор вакансий моделью» — `features/vacancy-parsing.md` 🟨

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant Q as Vercel Queues
  participant R as route queues/parse-provider-vacancy
  participant P as Parser
  participant RJ as ProviderVacancies
  participant V as Vacancies
  participant X as Extractor
  participant M as Vercel AI Gateway
  participant D as Db
  Q->>R: сообщение { providerVacancyId }
  R->>P: parse(providerVacancyId)
  P->>+RJ: load(providerVacancyId)
  RJ->>+D: SELECT provider_vacancies, boards, companies WHERE id
  D-->>-RJ: строка, доска и компания
  rect rgba(245, 158, 11, 0.2)
    RJ-->>-P: ProviderVacancy с vacancyId, contentHash, closedAt
  end
  rect rgba(245, 158, 11, 0.2)
    alt строки нет, она не pending или закрыта
      P-->>R: skipped
    else строка pending и открыта
      P->>+V: loadOccupationLeaves()
      V->>+D: SELECT occupations
      D-->>-V: дерево профессий
      V-->>-P: листья профессий
      P->>X: extract(строка, листья профессий)
      X->>M: generateObject, таймаут 60 с
      alt ответ по схеме
        rect rgba(16, 185, 129, 0.2)
          M-->>X: поля вакансии и навыки
          X-->>P: поля вакансии, навыки и названия мест
        end
        P->>+V: locatePlaces(названия мест)
        V->>+D: SELECT geo_aliases, geo_cities, geo_regions
        D-->>-V: места справочника
        V-->>-P: места вакансии
        P->>P: newVacancyOf, поля строки поверх ответа модели
        Note over P,D: одна транзакция, открывает Parser
        P->>+V: save(NewVacancy, vacancyId строки или null)
        alt vacancyId null
          V->>D: INSERT vacancies, vacancy_locations
        else вакансия есть
          V->>D: UPDATE vacancies, заменить vacancy_locations
        end
        rect rgba(16, 185, 129, 0.2)
          Note over V,D: search_vector в INSERT или UPDATE — плюс навыки с весом B
          V->>D: DELETE vacancy_skills вакансии
          V->>D: INSERT vacancy_skills по порядку ответа, skill_id NULL
        end
        V-->>-P: id вакансии
        P->>RJ: link(providerVacancyId, vacancyId, contentHash)
        alt строка pending с тем же хешем
          RJ-->>P: связано, COMMIT
          P-->>R: done
        else строку уже взяли или пришла новая версия
          RJ-->>P: ProviderVacancyAlreadyParsed, ROLLBACK
          P-->>R: skipped
        end
      else таймаут или ответ не по схеме
        M-->>X: нет ответа или ответ не по схеме
        X-->>P: TimeoutError или AiError
        P->>+RJ: markFailed(providerVacancyId, contentHash, ошибка)
        RJ->>+D: UPDATE SET failed WHERE pending и тот же хеш
        D-->>-RJ: 0 или 1 строка
        RJ-->>-P: отмечено или нет
        alt строка была pending
          P-->>R: failed
        else строку уже взяли
          P-->>R: skipped
        end
      else модель недоступна
        M-->>X: ошибка сети или доступа
        X-->>P: AiError
        P-->>R: AiError
      end
    end
  end
  alt done, failed или skipped
    R-->>Q: 200, сообщение обработано
  else ошибка модели, справочника или базы
    R-->>Q: 500, очередь доставит сообщение снова
  end
```

Шаг `Vacancies.save` крупно — здесь сохраняются навыки:

```mermaid
sequenceDiagram
  participant P as Parser
  participant V as Vacancies
  participant D as Db
  P->>+V: save(NewVacancy с навыками, vacancyId)
  alt новая вакансия
    V->>D: INSERT vacancies
  else переразбор
    V->>D: UPDATE vacancies
  end
  V->>D: заменить vacancy_locations
  rect rgba(16, 185, 129, 0.2)
    V->>D: DELETE vacancy_skills вакансии
    V->>D: INSERT vacancy_skills: навык, обязателен
  end
  V-->>-P: id вакансии
```

Правила:

- 🟩 **Навыки — из ответа модели, по порядку.** Модель возвращает `skills: [{ raw, required }]`: навык словами текста и `true` — обязателен, `false` — «будет плюсом»; навыков нет в тексте — пустой список. `vacancy_skills` пишется в порядке ответа, `position` с 0, `skill_id` NULL. Навыки входят в `search_vector` с весом B той же функцией, что название.
- 🟩 **Переразбор обновляет ту же вакансию.** Строка с `vacancy_id` после разбора обновляет эту вакансию (`UPDATE`), её места и навыки заменяются целиком; id вакансии не меняется. Строка без `vacancy_id` — новая вакансия, как сейчас.
- 🟨 **Повтор сообщения безопасен.** `ProviderVacancies.link` ставит `done` условным `UPDATE` только у строки `pending` с тем же `content_hash`, что был при `load`; иначе `ProviderVacancyAlreadyParsed` откатывает транзакцию. Так повтор, два одновременных сообщения или разбор устаревшей версии не создают вторую вакансию и не затирают новую версию. `markFailed` тоже сверяет хеш.
- 🟨 **Упавший переразбор оставляет вакансию прежней.** Строка с `vacancy_id` может быть `pending` и `failed`; вакансия остаётся последней удачной версией.
- 🟩 **Закрытая строка не разбирается.** Строка с `closed_at` — `skipped` без вызова модели.

#### Данные

| Таблица | Как | Изменение |
| --- | --- | --- |
| `api_boards.provider_vacancies` | читает, пишет | 🟥 CHECK `provider_vacancies_vacancy_id_check` убирается: `pending` и `failed` строка может ссылаться на вакансию. 🟨 `closed_at` начинает писаться. |
| `vacancies` | пишет | 🟨 Переразбор — `UPDATE` той же строки. 🟨 `closed_at`, `closed_reason = gone` пишет опрос. 🟨 `search_vector` — плюс навыки с весом B. |
| `vacancy_skills` | пишет | 🟩 Начинает писаться разбором; при переразборе заменяется. |
| `vacancy_locations` | пишет | 🟨 При переразборе заменяется. |

Связь, которая начинает заполняться:

```mermaid
erDiagram
  vacancies ||--o{ vacancy_skills : "навыки вакансии"
  vacancy_skills {
    uuid vacancy_id PK
    smallint position PK
    text raw
    boolean required
    uuid skill_id FK
  }
```

### Этапы

1. **Навыки.** `skills` в `VacancyFields` и промпте, `Vacancies.save` пишет `vacancy_skills` и навыки в `search_vector`. Сценарии: С1. Схемы: шаг `Vacancies.save` крупно, стрелка `Vacancies → Db` на карте, «Данные» про `vacancy_skills` и `search_vector`, правило про навыки, шаг Extractor.
2. **Переразбор изменённых.** Миграция без CHECK, `upsert` переводит изменённые в `pending`, ключ очереди `id:content_hash`, `save` обновляет вакансию, `link` и `markFailed` сверяют хеш. Сценарии: С2, С3, С4, С5. Схемы: шаги `upsert`, `send`, `save`, `link`, правила про переразбор и повтор.
3. **Закрытие и открытие.** Транзакция опроса в `Fetcher.run`, `ProviderVacancies.closeMissing`, `Vacancies.close` и `reopen`, `closed` в итоге опроса и логе, разбор пропускает закрытые. Сценарии: С6, С7, С8, С9. Схемы: стрелка `Fetcher → Vacancies`, блок закрытия в опросе, правила про закрытие.

### Решения

- **Причина закрытия — только `gone`.** Ни Greenhouse, ни Ashby не отдают закрытые вакансии в списке, поэтому `source_closed` этой задаче не нужен.
- **Запросы к таблицам — методы их сервисов.** `closeMissing` — у `ProviderVacancies`, `close` и `reopen` — у `Vacancies`; транзакцию открывает `Fetcher`, как `Parser` при разборе.
- **Упавшие по модели строки сами не повторяются.** Второй шанс — только когда вакансия изменилась на доске.
- Имена внутри пакетов агент выбирает сам; новый сервис или таблица вне плана — только через «Отклонения от плана».

### Вне задачи

- Справочник навыков, алиасы, `skill_id` — #53. Навыки уже разобранных вакансий: появятся, когда вакансия изменится на доске.
- История опросов и пауза после сбоев (#87), опрос через очередь (#89), десятки досок (#84) — следующая фича про опрос досок.
- Закрытие по `expires_at` и вручную, дубли (`duplicate_of_id`), пересчёт USD при смене курса.
- Перекладывать существующий код `packages/boards` по папкам шаблона модуля (`AGENTS.md`, «Структура модуля»): старые файлы остаются, где лежат. Новый код кладётся по шаблону. Вход пакета на одно имя `Boards` — часть задачи (см. «Публичное API»).

### Как проверить руками

На превью PR, до 10 минут. SQL — в Neon SQL Editor на ветке превью.

1. `UPDATE api_boards.provider_vacancies SET content_hash = 'x' WHERE id = (SELECT id FROM api_boards.provider_vacancies WHERE status = 'done' LIMIT 1) RETURNING id, vacancy_id;` — запомнить оба id.
2. Взять ещё одну строку `done` и поставить ей `external_id = 'gone-test'`; запомнить её `vacancy_id`.
3. `UPDATE api_boards.boards SET next_run_at = now();` и вызвать `curl -H "Authorization: Bearer $CRON_SECRET" https://<превью>/api/cron/api-boards` — в ответе `changed` не меньше 1 и `closed` = 1.
4. Через минуту: строка из шага 1 снова `done` с тем же `vacancy_id`, у этой вакансии есть строки `vacancy_skills`.
5. Вакансия из шага 2 — `closed_at` есть, `closed_reason = gone`; на `/vacancies` её нет.

### После мержа

- Закрыть #80, #85, #86 ссылкой на PR.

### Критерии готовности

- [ ] Каждый сценарий — тест, его имя начинается с номера: `С6. Пропавшая закрывается`.
- [ ] `docs/architecture` совпадает с «Что меняется на схемах» без цветов; каждое расхождение — в разделе PR «Отклонения от плана».
- [ ] После каждого этапа `pnpm check` и `pnpm test` зелёные.
