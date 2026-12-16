# Разбор вакансий моделью

Превращает новые строки `api_boards.raw_jobs` в вакансии `vacancies` с местами, профессией и вилкой в USD: модель извлекает поля из текста, код дописывает то, что уже знает. Запускается в том же кроне сразу после [опроса досок](board-polling.md).

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant R as route cron/api-boards
  participant J as runRawJobParsing
  participant O as loadOccupationLeaves
  participant X as RawJobExtractor
  participant M as Vercel AI Gateway
  participant L as locatePlaces
  participant V as saveVacancy
  participant D as Db
  R->>+J: runRawJobParsing()
  J->>+D: SELECT raw_jobs, boards, companies WHERE pending LIMIT 20
  D-->>-J: строки pending, старые первыми
  J->>+O: loadOccupationLeaves()
  O->>+D: SELECT occupations
  D-->>-O: дерево профессий
  O-->>-J: листья профессий
  loop каждая строка, до 5 одновременно
    J->>X: extract(строка, листья профессий)
    X->>M: generateObject, таймаут 60 с
    alt ответ по схеме
      M-->>X: поля вакансии
      X-->>J: поля вакансии и названия мест
      J->>+L: locatePlaces(названия мест)
      L->>+D: SELECT geo_aliases, geo_cities, geo_regions
      D-->>-L: места справочника
      L-->>-J: места вакансии
      J->>J: vacancyDraftOf, поля строки поверх ответа модели
      Note over J,D: одна транзакция
      J->>+V: saveVacancy(черновик)
      V->>+D: SELECT occupations, currency_rates
      D-->>-V: профессия и курс к USD
      V->>+D: INSERT vacancies, vacancy_locations
      D-->>-V: id вакансии
      V-->>-J: id вакансии
      J->>D: UPDATE raw_jobs SET vacancy_id, done WHERE pending
      alt строка ещё pending
        D-->>J: 1 строка, COMMIT, итог done
      else строку уже взяли
        D-->>J: 0 строк, ROLLBACK, итог skipped
      end
    else таймаут или ответ не по схеме
      M-->>X: нет ответа или ответ не по схеме
      X-->>J: TimeoutError или AiError
      J->>D: UPDATE raw_jobs SET failed WHERE pending
      alt строка ещё pending
        D-->>J: 1 строка, итог failed
      else строку уже взяли
        D-->>J: 0 строк, итог skipped
      end
    else модель недоступна
      M-->>X: ошибка сети или доступа
      X-->>J: AiError
      J-->>R: AiError, разбор прерван, ответ 500
    end
  end
  J-->>-R: итог done, failed, skipped
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.raw_jobs`](../database.md#api_boardsraw_jobs) | читает, пишет | Строки `pending` на разбор; итог — `done` с `vacancy_id` или `failed` с `last_error`. |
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

- **За запуск — до 20 строк, по 5 одновременно, старые первыми.** Берутся строки `pending` без `vacancy_id` по `created_at`; вызов модели ограничен 60 с, поэтому разбор вместе с опросом укладывается в `maxDuration` роута 300 с.
- **Сбой одной строки и сбой разбора различаются.** Таймаут, `StructuredOutputError`, `InvalidOutputError` и `ContentPolicyError` делают строку `failed`, остальные разбираются дальше. Любая другая ошибка модели (ключ, квота, сеть), сбой гео-справочника или базы прерывает весь разбор с ответом 500: недоделанные строки остаются `pending` до следующего запуска.
- **Повторов нет.** Строка `failed` такой и остаётся, а изменённая на доске вакансия не переразбирается: `vacancies` только вставляет, обновления и закрытия нет.
- **Вакансия и связь строки пишутся одной транзакцией.** `linkRawJob` ставит `done` условным `UPDATE` только у строки `pending` без `vacancy_id`; не обновил — транзакция откатывается, строка считается `skipped`. Так параллельный запуск не создаёт вторую вакансию.
- **Модель не заполняет то, что известно коду.** Название, компания, ссылка, даты и доска берутся из строки; `workplace` провайдера ставится поверх ответа. Зарплата провайдера (есть хоть одна граница) переносится как есть с `salary_source = 'provider'`, иначе вилка модели проходит `normalizeSalary` и пишется с `'text'` или не пишется вовсе.
- **Профессия — лист дерева или `root`.** Модель выбирает id из листьев в системном промпте; `null`, не лист, архивный или неизвестный id при записи становятся `root`.
- **Вилка в USD — по последнему курсу на день записи (UTC) или раньше.** Нет курса, периода или зарплаты — `salary_month_*_usd` пустые; пересчёта при смене курса нет.

## Код

- `packages/api-boards/src/raw-job-parsing.ts` — `runRawJobParsing`: цикл разбора и правило сбоя одной строки.
- `packages/api-boards/src/raw-job.ts` — запросы к `raw_jobs`: выбор `pending`, связь, `failed`.
- `packages/api-boards/src/raw-job-extractor.ts` — сервис `RawJobExtractor`: модель через AI Gateway, таймаут.
- `packages/api-boards/src/raw-job-prompt.ts` — системный промпт и текст вакансии для модели.
- `packages/api-boards/src/vacancy-draft.ts` — черновик вакансии из строки и ответа модели, выбор зарплаты.
- `packages/vacancies/src/vacancy-fields.ts` — схема полей вакансии для модели.
- `packages/vacancies/src/save-vacancy.ts` — запись в `vacancies`, `search_vector`.
- `packages/vacancies/src/vacancy-places.ts` — места к справочнику и `vacancy_locations`.
- `packages/vacancies/src/occupation-catalog.ts` — листья профессий и сверка выбора.
- `packages/vacancies/src/normalize-salary.ts` — проверка вилки из текста.
- `packages/vacancies/src/salary-month-usd.ts` — вилка в USD за месяц.
- `packages/vacancies/src/currency-rates.ts` — курс на день записи.
- `packages/vacancies/src/fingerprint.ts` — `fingerprint` вакансии.
