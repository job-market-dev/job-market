# Разбор вакансий моделью

Превращает новую строку `api_boards.provider_vacancies` в вакансию `vacancies` с местами, профессией и вилкой в USD: модель извлекает поля из текста, код дописывает то, что уже знает. [Опрос досок](board-polling.md) кладёт id каждой строки `pending` в очередь Vercel Queues `parse-provider-vacancy`, очередь на каждое сообщение вызывает роут `POST /api/queues/parse-provider-vacancy`, а тот — `ProviderVacancyParser.parse`.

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
  participant P as ProviderVacancyParser
  participant RJ as ProviderVacancies
  participant V as Vacancies
  participant X as ProviderVacancyExtractor
  participant M as Vercel AI Gateway
  participant D as Db
  Q->>R: сообщение { providerVacancyId }
  R->>P: parse(providerVacancyId)
  P->>+RJ: load(providerVacancyId)
  RJ->>+D: SELECT provider_vacancies, boards, companies WHERE id
  D-->>-RJ: строка, доска и компания
  RJ-->>-P: ProviderVacancy
  alt строки нет или она не pending
    P-->>R: skipped
  else строка pending
    P->>+V: loadOccupationLeaves()
    V->>+D: SELECT occupations
    D-->>-V: дерево профессий
    V-->>-P: листья профессий
    P->>X: extract(строка, листья профессий)
    X->>M: generateObject, таймаут 60 с
    alt ответ по схеме
      M-->>X: поля вакансии
      X-->>P: поля вакансии и названия мест
      P->>+V: locatePlaces(названия мест)
      V->>+D: SELECT geo_aliases, geo_cities, geo_regions
      D-->>-V: места справочника
      V-->>-P: места вакансии
      P->>P: vacancyDraftOf, поля строки поверх ответа модели
      Note over P,D: одна транзакция, открывает ProviderVacancyParser
      P->>+V: save(черновик)
      V->>+D: SELECT occupations, currency_rates, INSERT vacancies, vacancy_locations
      D-->>-V: id вакансии
      V-->>-P: id вакансии
      P->>RJ: link(providerVacancyId, vacancyId)
      alt строка ещё pending
        RJ-->>P: связано, COMMIT
        P-->>R: done
      else строку уже взяли
        RJ-->>P: ProviderVacancyAlreadyParsed, ROLLBACK
        P-->>R: skipped
      end
    else таймаут или ответ не по схеме
      M-->>X: нет ответа или ответ не по схеме
      X-->>P: TimeoutError или AiError
      P->>+RJ: markFailed(providerVacancyId, ошибка)
      RJ->>+D: UPDATE provider_vacancies SET failed WHERE pending
      D-->>-RJ: 0 или 1 строка
      RJ-->>-P: отмечено
      P-->>R: failed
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

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.provider_vacancies`](../database.md#api_boardsprovider_vacancies) | читает, пишет | Строка на разбор; итог — `done` с `vacancy_id` или `failed` с `last_error`. |
| [`api_boards.boards`](../database.md#api_boardsboards) | читает | Название доски и компания строки. |
| [`companies`](../database.md#companies) | читает | Название компании для промпта и вакансии. |
| [`occupations`](../database.md#occupations) | читает | Листья дерева профессий для промпта и сверка выбора модели. |
| [`geo_aliases`](../database.md#geo_aliases) | читает | Поиск мест вакансии по названиям. |
| [`geo_cities`](../database.md#geo_cities) | читает | Город найденного места. |
| [`geo_regions`](../database.md#geo_regions) | читает | Отсев архивных регионов. |
| [`currency_rates`](../database.md#currency_rates) | читает | Курс для `salary_month_*_usd`. |
| [`vacancies`](../database.md#vacancies) | пишет | Новая вакансия с `source = 'api'`. |
| [`vacancy_locations`](../database.md#vacancy_locations) | пишет | Места вакансии, сведённые к справочнику. |

## Правила

- **Одно сообщение — одна строка.** В сообщении только `{ providerVacancyId }`: строку парсер читает сам через `ProviderVacancies.load`, поэтому в очереди нет копии данных, которая могла устареть. Сколько строк разбирается одновременно, решает очередь, а не код.
- **Сбой одной вакансии и общий сбой различаются.** Таймаут, `StructuredOutputError`, `InvalidOutputError` и `ContentPolicyError` касаются только этой строки (`failsOnlyThisProviderVacancy`): `ProviderVacancies.markFailed`, ответ 200, повтора нет. Любая другая ошибка модели (ключ, квота, сеть), сбой гео-справочника или базы — ответ 500: строка остаётся `pending`, и очередь доставит сообщение снова.
- **Повтор сообщения безопасен.** Опрос шлёт строку, пока она `pending`, поэтому одна строка может прийти несколько раз. Строки нет или она не `pending` — `skipped` без вызова модели; `ProviderVacancies.link` ставит `done` условным `UPDATE` только у строки `pending` без `vacancy_id`, иначе `ProviderVacancyAlreadyParsed` откатывает транзакцию. Так повтор или два одновременных сообщения не создают вторую вакансию.
- **Транзакцию открывает парсер, а не сервисы таблиц.** `Vacancies.save` и `ProviderVacancies.link` идут внутри одной `Db.transaction` в `ProviderVacancyParser.parse`: вакансия без связанной строки или строка `done` без вакансии невозможны.
- **Модель не заполняет то, что известно коду.** Название, компания, ссылка, даты и доска берутся из строки; `workplace` провайдера ставится поверх ответа. Зарплата провайдера (есть хоть одна граница) переносится как есть с `salary_source = 'provider'`, иначе вилка модели проходит `normalizeSalary` и пишется с `'text'` или не пишется вовсе.
- **Профессия — лист дерева или `root`.** Модель выбирает id из листьев в системном промпте; `null`, не лист, архивный или неизвестный id при записи становятся `root`.
- **Вилка в USD — по последнему курсу на день записи (UTC) или раньше.** Нет курса, периода или зарплаты — `salary_month_*_usd` пустые; пересчёта при смене курса нет.

## Код

- `apps/web/src/app/api/queues/parse-provider-vacancy/route.ts` — точка входа: `handleCallback` из `@vercel/queue`, `ProviderVacancyParser.parse`.
- `apps/web/vercel.json` — подписка роута на топик `parse-provider-vacancy` (`experimentalTriggers`), повтор через 60 с.
- `packages/boards/src/parser/provider-vacancy-parser.ts` — сервис `ProviderVacancyParser`: разбор одной строки, транзакция, правило сбоя одной строки, `ParseReport`.
- `packages/boards/src/parser/provider-vacancy-extractor.ts` — сервис `ProviderVacancyExtractor`: модель через AI Gateway, таймаут.
- `packages/boards/src/parser/provider-vacancy-prompt.ts` — системный промпт и текст вакансии для модели.
- `packages/boards/src/parser/vacancy-draft.ts` — черновик вакансии из строки и ответа модели, выбор зарплаты.
- `packages/boards/src/provider-vacancy/` — сервис `ProviderVacancies`: `load`, `link`, `markFailed`, `ProviderVacancyAlreadyParsed`.
- `packages/vacancies/src/vacancies.ts` — сервис `Vacancies`: `loadOccupationLeaves`, `locatePlaces`, `save`.
- `packages/vacancies/src/vacancy-fields.ts` — схема полей вакансии для модели.
- `packages/vacancies/src/occupation-catalog.ts` — сверка выбора профессии с деревом.
- `packages/vacancies/src/normalize-salary.ts` — проверка вилки из текста.
- `packages/vacancies/src/salary-month-usd.ts` — вилка в USD за месяц.
- `packages/vacancies/src/currency-rates.ts` — курс на день записи.
- `packages/vacancies/src/fingerprint.ts` — `fingerprint` вакансии.
