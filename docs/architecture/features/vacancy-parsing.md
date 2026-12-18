# Разбор вакансий моделью

Превращает новую или изменённую строку `api_boards.provider_vacancies` в вакансию `vacancies` с местами, профессией и вилкой в USD: модель извлекает поля из текста, код дописывает то, что уже знает; изменённая строка обновляет ту же вакансию. [Опрос досок](board-polling.md) кладёт id каждой строки `pending` в очередь Vercel Queues `parse-provider-vacancy`, очередь на каждое сообщение вызывает роут `POST /api/queues/parse-provider-vacancy`, а тот — `Parser.parse`.

## Сценарий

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
  RJ-->>-P: ProviderVacancy с vacancyId, contentHash и closedAt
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
      M-->>X: поля вакансии и навыки
      X-->>P: поля вакансии, навыки и названия мест
      P->>P: newVacancyOf, поля строки поверх ответа модели
      Note over P,D: одна транзакция, открывает Parser
      P->>RJ: lockToLink(providerVacancyId, contentHash)
      RJ->>+D: SELECT provider_vacancies FOR UPDATE WHERE pending, тот же хеш и открыта
      D-->>-RJ: 0 или 1 строка
      alt строку уже взяли, пришла новая версия или строка закрыта
        RJ-->>P: ProviderVacancyAlreadyParsed, ROLLBACK
        P-->>R: skipped
      else строка pending с тем же хешем и открыта
        RJ-->>P: строка заблокирована, её vacancyId или null
        P->>+V: save(NewVacancy, vacancyId заблокированной строки)
        V->>+D: SELECT geo_aliases, geo_cities, geo_regions, occupations, currency_rates, INSERT или UPDATE vacancies, заменить vacancy_locations и vacancy_skills
        D-->>-V: id вакансии
        V-->>-P: id вакансии
        P->>+RJ: link(providerVacancyId, vacancyId)
        RJ-->>-P: строка done с vacancy_id, COMMIT
        P-->>R: done
      end
    else таймаут или ответ не по схеме
      M-->>X: нет ответа или ответ не по схеме
      X-->>P: TimeoutError или AiError
      P->>+RJ: markFailed(providerVacancyId, contentHash, ошибка)
      RJ->>+D: UPDATE provider_vacancies SET failed WHERE pending и тот же хеш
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
  alt done, failed или skipped
    R-->>Q: 200, сообщение обработано
  else ошибка модели, справочника или базы
    R-->>Q: 500, очередь доставит сообщение снова
  end
```

Шаг `Vacancies.save` крупно — здесь ищутся места и сохраняются навыки:

```mermaid
sequenceDiagram
  participant P as Parser
  participant V as Vacancies
  participant D as Db
  P->>+V: save(NewVacancy с навыками и названиями мест, vacancyId)
  V->>+D: SELECT geo_aliases, geo_cities, geo_regions
  D-->>-V: места справочника
  alt новая вакансия, vacancyId null
    V->>D: INSERT vacancies, search_vector с навыками
    D-->>V: id вакансии
  else переразбор
    V->>D: INSERT vacancies с id строки ON CONFLICT (id) DO UPDATE, search_vector с навыками
    D-->>V: тот же id
    V->>D: DELETE vacancy_locations, vacancy_skills вакансии
    D-->>V: удалено
  end
  opt есть места
    V->>+D: INSERT vacancy_locations
    D-->>-V: места записаны
  end
  opt есть навыки
    V->>+D: INSERT vacancy_skills по порядку ответа, skill_id NULL
    D-->>-V: навыки записаны
  end
  V-->>-P: id вакансии
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.provider_vacancies`](../database.md#api_boardsprovider_vacancies) | читает, пишет | Строка на разбор; итог — `done` с `vacancy_id` или `failed` с `last_error`. Переиндекс читает `content` строк `done` с вакансией. |
| [`api_boards.boards`](../database.md#api_boardsboards) | читает | Название доски и компания строки. |
| [`companies`](../database.md#companies) | читает | Название компании для промпта и вакансии. |
| [`occupations`](../database.md#occupations) | читает | Листья дерева профессий для промпта и сверка выбора модели. |
| [`geo_aliases`](../database.md#geo_aliases) | читает | Поиск мест вакансии по названиям. |
| [`geo_cities`](../database.md#geo_cities) | читает | Город найденного места. |
| [`geo_regions`](../database.md#geo_regions) | читает | Отсев архивных регионов. |
| [`currency_rates`](../database.md#currency_rates) | читает | Курс для `salary_month_*_usd`. |
| [`vacancies`](../database.md#vacancies) | читает, пишет | Новая вакансия с `source = 'api'` или при переразборе — та же строка; в `search_vector` — и навыки, текст через `searchTerms`. Переиндекс читает поля вакансии и пишет только `search_vector`. |
| [`vacancy_locations`](../database.md#vacancy_locations) | пишет | Места вакансии, сведённые к справочнику; при переразборе заменяются. |
| [`vacancy_skills`](../database.md#vacancy_skills) | читает, пишет | Навыки вакансии в порядке ответа модели; при переразборе заменяются. Переиндекс читает `raw` для веса B. |

## Правила

- **Одно сообщение — одна строка.** В сообщении только `{ providerVacancyId }`: строку парсер читает сам через `ProviderVacancies.load`, поэтому в очереди нет копии данных, которая могла устареть. Сколько строк разбирается одновременно, решает очередь, а не код.
- **Сбой одной вакансии и общий сбой различаются.** Таймаут, `StructuredOutputError`, `InvalidOutputError` и `ContentPolicyError` касаются только этой строки (`failsOnlyThisProviderVacancy`): `ProviderVacancies.markFailed`, ответ 200, повтора нет. Любая другая ошибка модели (ключ, квота, сеть), сбой гео-справочника или базы — ответ 500: строка остаётся `pending`, и очередь доставит сообщение снова через 1, 2, 4, 8 и 16 минут. После шестой неудачной доставки сообщение снимается (`retry` в `handleCallback` роута), строка так и остаётся `pending`, и её снова отправит в очередь опрос доски, но не раньше чем через сутки после прошлой отправки: сообщение с тем же `idempotencyKey` (`деплой:id:content_hash`) очередь в эти сутки считает дублем. Новый деплой ключ меняет: очередь доставляет сообщение только в тот деплой, который его отправил, поэтому после починки старые сообщения так и падают на старом коде, а опрос из нового деплоя отправляет строку заново. Так постоянная ошибка (например, модель отвергает схему ответа) не повторяется бесконечно.
- **Повтор сообщения безопасен.** Опрос шлёт строку, пока она `pending`, поэтому одна строка может прийти несколько раз. Строки нет, она не `pending` или закрыта (`closed_at`: вакансия пропала с доски) — `skipped` без вызова модели. Транзакция записи начинается с `ProviderVacancies.lockToLink`: `SELECT … FOR UPDATE` строки, только если она всё ещё `pending`, открыта и с тем же `content_hash`, что был при `load`; иначе `ProviderVacancyAlreadyParsed` откатывает транзакцию, и строка, закрытая во время разбора, не связывается с вакансией. Так повтор, два одновременных сообщения или разбор устаревшей версии не создают вторую вакансию и не затирают новую версию. `markFailed` тоже сверяет хеш.
- **Переразбор обновляет ту же вакансию.** Строка с `vacancy_id` пишет вакансию с этим id (`INSERT … ON CONFLICT (id) DO UPDATE`), её места и навыки заменяются целиком; id, `created_at`, `closed_at` и `duplicate_of_id` не меняются. Упавший переразбор оставляет вакансию последней удачной версией: строка с `vacancy_id` может быть `pending` и `failed`.
- **Транзакцию открывает парсер, а не сервисы таблиц.** `ProviderVacancies.lockToLink`, `Vacancies.save` и `ProviderVacancies.link` идут внутри одной `Db.transaction` в `Parser.parse`: вакансия без связанной строки или строка `done` без вакансии невозможны. Строку парсер блокирует раньше вакансии, как и опрос, который сначала пишет строки, а потом закрывает и открывает вакансии: при обратном порядке они ждали бы друг друга.
- **Модель не заполняет то, что известно коду.** Название, компания, ссылка, даты и доска берутся из строки; `workplace` провайдера ставится поверх ответа. Зарплата провайдера (есть хоть одна граница) переносится как есть с `salary_source = 'provider'`, иначе вилка модели проходит `normalizeSalary` и пишется с `'text'` или не пишется вовсе. Вилка в USD — по последнему курсу на день записи (UTC) или раньше; нет курса, периода или зарплаты — `salary_month_*_usd` пустые, пересчёта при смене курса нет.
- **Навыки — из ответа модели, по порядку.** Модель возвращает `skills: [{ raw, required }]`: навык словами текста и `true` — обязателен, `false` — «будет плюсом»; навыков нет в тексте — пустой список. `vacancy_skills` пишется в порядке ответа, `position` с 0, `skill_id` NULL. Навыки входят в `search_vector` с весом B той же функцией, что название.
- **Текст для `search_vector` и запрос поиска проходят одну чистую функцию `searchTerms` — три правила, без списка слов,** поэтому они работают и для технологий, которых мы заранее не знаем. `+` и `#` в конце слова сразу после буквы пишутся словами (`c++` → `cplusplus`, `c#` → `csharp`, `notepad++` → `notepadplusplus`; `5+ years` и `18+` не трогаются); точка в начале слова — словом (`.NET Core` → `dotnet core`); слово с точкой или косой чертой между буквами остаётся целым и добавляется частями рядом (`react.js` → `react.js react js`, `ci/cd` → `ci/cd ci cd`). Не трогаются ссылки со схемой или `www.`, почта и числа (`3.12`); голый `example.com` делится, как `react.js`. В запросе синтаксис сохраняется (`-c++` → `-cplusplus`), а слово с точкой или косой чертой вне кавычек и после минуса остаётся целым: в тексте оно уже хранится целиком, а части сломали бы минус; внутри кавычек части добавляются, как в тексте, иначе фраза не совпала бы с текстом.
- **Старые вакансии перестраиваются командой `pnpm --filter @job-market/web search:reindex` (скрипт `apps/web`, сервис `SearchReindex` из пакета досок).** Индекс строится при записи, поэтому без пересчёта вакансии до смены правил ищутся по старым. Для каждой строки `done` с вакансией `Vacancies.reindexSearch` строит `search_vector` из сохранённых полей вакансии, навыков `vacancy_skills.raw` и исходного текста `provider_vacancies.content` для веса D; строки `pending` и `failed` пропускаются: в их `content` уже новый текст, а поля вакансии — от прошлого разбора. Повторный запуск ничего не меняет.
- **В схеме ответа модели не больше 16 полей, которые могут быть `null`.** Больше Anthropic не принимает (ответ 400 на каждую вакансию). Поэтому схема модели (`ModelVacancyFields`) отличается от `VacancyFields`: страна, город и регион места — пустая строка вместо `null`, зарплата — всегда объект, «зарплаты нет» — все её поля `null`. `newVacancyOf` переводит пустые строки места в `null`. Предел проверяет тест схемы.
- **Профессия — лист дерева или `root`.** Модель выбирает id из листьев в системном промпте; `null`, не лист, архивный или неизвестный id при записи становятся `root`.
- **Место ищется по самому точному полю, которое распозналось.** Модель делит каждое место на город, страну и регион словами текста; `resolvePlaces` сравнивает их с `geo_aliases` после `normalizeName` (без диакритики и регистра), без архивных городов и регионов. Город ищется в стране этого же места, если она распозналась, а из одноимённых берётся самый крупный, если он больше следующего в 5 раз. Итог — `resolution` строки `vacancy_locations`: `resolved`, `partial` (распознано только менее точное поле, например страна без города), `not_found` или `ambiguous` (тогда хранится только текст `raw`). `Worldwide`, `Anywhere`, «весь мир», «откуда угодно» строкой не хранятся, а ставят `is_remote_from_anywhere`; место с `remote` — роль `hiring`, иначе `office`.

## Код

- `apps/web/src/app/api/queues/parse-provider-vacancy/route.ts` — точка входа: `handleCallback` из `@vercel/queue`, `Parser.parse`.
- `apps/web/vercel.json` — подписка роута на топик `parse-provider-vacancy` (`experimentalTriggers`), задержку повторов задаёт `retry` роута.
