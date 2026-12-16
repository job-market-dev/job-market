# Разбор вакансий моделью

Превращает новую строку `api_boards.provider_vacancies` в вакансию `vacancies` с местами, профессией и вилкой в USD: модель извлекает поля из текста, код дописывает то, что уже знает. [Опрос досок](board-polling.md) кладёт id каждой строки `pending` в очередь Vercel Queues `parse-provider-vacancy`, очередь на каждое сообщение вызывает роут `POST /api/queues/parse-provider-vacancy`, а тот — `Parser.parse`.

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
      M-->>X: поля вакансии и навыки
      X-->>P: поля вакансии, навыки и названия мест
      P->>+V: locatePlaces(названия мест)
      V->>+D: SELECT geo_aliases, geo_cities, geo_regions
      D-->>-V: места справочника
      V-->>-P: места вакансии
      P->>P: newVacancyOf, поля строки поверх ответа модели
      Note over P,D: одна транзакция, открывает Parser
      P->>+V: save(NewVacancy)
      V->>+D: SELECT occupations, currency_rates, INSERT vacancies, vacancy_locations, vacancy_skills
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

Шаг `Vacancies.save` крупно — здесь сохраняются навыки:

```mermaid
sequenceDiagram
  participant P as Parser
  participant V as Vacancies
  participant D as Db
  P->>+V: save(NewVacancy с навыками)
  V->>+D: INSERT vacancies, search_vector с навыками
  D-->>-V: id вакансии
  V->>+D: INSERT vacancy_locations
  D-->>-V: места записаны
  V->>+D: INSERT vacancy_skills: навык, обязателен
  D-->>-V: навыки записаны
  V-->>-P: id вакансии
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
| [`vacancies`](../database.md#vacancies) | пишет | Новая вакансия с `source = 'api'`; в `search_vector` — и навыки. |
| [`vacancy_locations`](../database.md#vacancy_locations) | пишет | Места вакансии, сведённые к справочнику. |
| [`vacancy_skills`](../database.md#vacancy_skills) | пишет | Навыки вакансии в порядке ответа модели. |

## Правила

- **Одно сообщение — одна строка.** В сообщении только `{ providerVacancyId }`: строку парсер читает сам через `ProviderVacancies.load`, поэтому в очереди нет копии данных, которая могла устареть. Сколько строк разбирается одновременно, решает очередь, а не код.
- **Сбой одной вакансии и общий сбой различаются.** Таймаут, `StructuredOutputError`, `InvalidOutputError` и `ContentPolicyError` касаются только этой строки (`failsOnlyThisProviderVacancy`): `ProviderVacancies.markFailed`, ответ 200, повтора нет. Любая другая ошибка модели (ключ, квота, сеть), сбой гео-справочника или базы — ответ 500: строка остаётся `pending`, и очередь доставит сообщение снова.
- **Повтор сообщения безопасен.** Опрос шлёт строку, пока она `pending`, поэтому одна строка может прийти несколько раз. Строки нет или она не `pending` — `skipped` без вызова модели; `ProviderVacancies.link` ставит `done` условным `UPDATE` только у строки `pending` без `vacancy_id`, иначе `ProviderVacancyAlreadyParsed` откатывает транзакцию. Так повтор или два одновременных сообщения не создают вторую вакансию.
- **Транзакцию открывает парсер, а не сервисы таблиц.** `Vacancies.save` и `ProviderVacancies.link` идут внутри одной `Db.transaction` в `Parser.parse`: вакансия без связанной строки или строка `done` без вакансии невозможны.
- **Модель не заполняет то, что известно коду.** Название, компания, ссылка, даты и доска берутся из строки; `workplace` провайдера ставится поверх ответа. Зарплата провайдера (есть хоть одна граница) переносится как есть с `salary_source = 'provider'`, иначе вилка модели проходит `normalizeSalary` и пишется с `'text'` или не пишется вовсе. Вилка в USD — по последнему курсу на день записи (UTC) или раньше; нет курса, периода или зарплаты — `salary_month_*_usd` пустые, пересчёта при смене курса нет.
- **Навыки — из ответа модели, по порядку.** Модель возвращает `skills: [{ raw, required }]`: навык словами текста и `true` — обязателен, `false` — «будет плюсом»; навыков нет в тексте — пустой список. `vacancy_skills` пишется в порядке ответа, `position` с 0, `skill_id` NULL. Навыки входят в `search_vector` с весом B той же функцией, что название.
- **Профессия — лист дерева или `root`.** Модель выбирает id из листьев в системном промпте; `null`, не лист, архивный или неизвестный id при записи становятся `root`.
- **Место ищется по самому точному полю, которое распозналось.** Модель делит каждое место на город, страну и регион словами текста; `resolvePlaces` сравнивает их с `geo_aliases` после `normalizeName` (без диакритики и регистра), без архивных городов и регионов. Город ищется в стране этого же места, если она распозналась, а из одноимённых берётся самый крупный, если он больше следующего в 5 раз. Итог — `resolution` строки `vacancy_locations`: `resolved`, `partial` (распознано только менее точное поле, например страна без города), `not_found` или `ambiguous` (тогда хранится только текст `raw`). `Worldwide`, `Anywhere`, «весь мир», «откуда угодно» строкой не хранятся, а ставят `is_remote_from_anywhere`; место с `remote` — роль `hiring`, иначе `office`.

## Код

- `apps/web/src/app/api/queues/parse-provider-vacancy/route.ts` — точка входа: `handleCallback` из `@vercel/queue`, `Parser.parse`.
- `apps/web/vercel.json` — подписка роута на топик `parse-provider-vacancy` (`experimentalTriggers`), повтор через 60 с.
