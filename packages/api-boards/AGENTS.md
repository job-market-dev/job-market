# `@job-market/api-boards`

Забирает все открытые вакансии с досок компаний у провайдеров с открытым API и сохраняет их в `api_boards.raw_jobs`.

## Граница

| Отвечает                                                               | Не отвечает (кто отвечает)                                        |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------- |
| опрос доски провайдера и приведение ответа к `BoardJob`, `contentHash` | таблицы `boards`, `raw_jobs` и сид-доски — `@job-market/database` |
| запись вакансий доски в `raw_jobs`                                     | расписание запуска и доступ к нему — крон `apps/web`              |
| выбор досок для опроса: все включённые                                 | пул базы и `DATABASE_URL` — `Db.layer` из `@job-market/database`  |

Наружу виден только `BoardPipeline` и типы и ошибки его метода. `BoardFetcher` и запросы к базе (`listEnabledBoards`, `upsertBoardRawJobs`) — внутренние.

## API

| Что                                                                                            | Зачем / контракт                                                                                                                                       |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BoardPipeline.run()` → `Effect<BoardPipelineRun, BoardFetchError \| EffectDrizzleQueryError>` | по очереди опрашивает включённые доски и пишет их вакансии в `raw_jobs`; итог — `boards` (сколько досок опрошено) и `jobs` (сколько вакансий записано) |
| `BoardFetchError`                                                                              | доску не удалось прочитать целиком: `provider`, `url` и исходная ошибка в `cause`                                                                      |
| `BoardPipeline.layer`                                                                          | готов к запуску, `R` пуст: `Db.layer`, HTTP-клиент (`FetchHttpClient`) и `BoardFetcher` слой ставит сам                                                |
| `BoardPipeline.layerWithoutDependencies`                                                       | требует `Db` и `BoardFetcher` — для теста с подменённым `BoardFetcher`                                                                                 |

Ошибка запроса drizzle приходит как есть.

## Устройство

- `src/board-fetcher.ts` — `BoardFetcher.fetchJobs(board)` выбирает функцию провайдера по `boards.provider`. `src/greenhouse.ts` — функция Greenhouse `fetchGreenhouseJobs`, сама берёт `HttpClient`; `BoardFetcher` берёт его в `make` и подставляет в `fetchJobs`.
- `src/board-pipeline.ts` — `BoardPipeline`: в `make` берёт `BoardFetcher` и `Db` и подставляет `Db` в запросы `listEnabledBoards` (`src/board-queries.ts`) и `upsertBoardRawJobs` (`src/raw-job-queries.ts`), которые сами делают `yield* Db`.
- `src/board-job.ts` — `BoardJob`, `contentHashOf` и `BoardFetchError`.

## Правила

- **Список всегда полный.** Любой сбой опроса — `BoardFetchError`, а не пустой список: сеть, таймаут 30 с на запрос вместе с чтением тела, статус не 2xx, редирект, ответ не по схеме, адрес доски без токена, провайдер без функции опроса. Редирект не следуется (`redirect: 'manual'`): неверный токен у провайдера может увести на сайт продукта, и пустая страница сошла бы за пустую доску.
- **`contentHash` — SHA-256 от JSON-массива полей в этом порядке:** `url`, `title`, `locations`, `content`, `publishedAt` (ISO), `expiresAt` (ISO или `null`), `workplace`, `salary` (`[min, max, currency, period]` или `null`). Это поля, которые получит экстрактор. `externalId` — ключ строки, `closed` — состояние, а не содержание, `raw` меняется без смены вакансии, поэтому в хеш они не входят. Сверка доски должна считать хеш той же формулой (`contentHashOf`), иначе все строки сочтутся изменёнными.
- **Upsert по `(board_id, external_id)` обновляет только поля `BoardJob`, `raw` и `content_hash`.** `status`, `attempts`, `vacancy_id`, `closed_at`, `last_error`, `processed_at` не трогает: их ведут разбор вакансии и сверка.
- **Доски опрашиваются по очереди, сбой одной прерывает `run`.** Следующие доски в этом запуске не опрашиваются, уже записанные вакансии остаются.

### Greenhouse

- **Адрес доски — `boards.greenhouse.io/{token}` или `job-boards.greenhouse.io/{token}`,** запрос — `GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`. Путь из нескольких частей или другой хост — `BoardFetchError`.
- **`publishedAt` — `first_published`, не `updated_at`:** `updated_at` меняется от правок в Greenhouse, а нужна дата публикации. `expiresAt` — `application_deadline`.
- **Места — `name` у `offices[]`:** `location` офиса часто `null`, а `name` есть всегда.
- **`content` раскодируется из HTML-сущностей, затем переводится в Markdown** (`entities`, `turndown`): Greenhouse отдаёт HTML экранированным (`&lt;p&gt;`).
- **`closed` — всегда `false`, `workplace` и `salary` — `null`:** список Greenhouse отдаёт только открытые вакансии, а формат места работы и зарплаты у него не общий, а в своих полях каждой компании.

## Ограничения

`run` — минимальная версия опроса из `docs/architecture/api-boards-services/README.md`:

- **Нет сверки.** Вакансии, пропавшие с доски, остаются в `raw_jobs` открытыми: `closed_at` никто не ставит.
- **Нет расписания доски и учёта сбоев.** `run` не принимает `boardId` от планировщика и сам берёт включённые доски; `fetch_runs`, `consecutive_failures` и `next_run_at` не пишутся. Сбой опроса — ошибка метода.
- **Нет постановки разбора.** `run` не зависит от `VacancyStore` и `JobParseQueue`: строки остаются в `pending`.
- **Вакансии доски пишутся одним `INSERT`.** Доска больше примерно 4 тыс. вакансий упрётся в лимит параметров Postgres (65 535).

## Зависимости

- Использует: `@job-market/database` (таблицы `boards`, `raw_jobs`, `Db`); внешние: `effect` (`HttpClient`, `Schema`), `drizzle-orm` (запросы), `entities` (HTML-сущности), `turndown` (HTML в Markdown).
- Используют: `apps/web` (роут `GET /api/cron/api-boards`).

## Команды

| Команда                                     | Что делает                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm --filter @job-market/api-boards test` | разбор снятого ответа Greenhouse и запись в `raw_jobs` на тестовой базе |

Тесты на базе — да. В тестовой базе уже есть сид-доска Airbnb: подменённый `BoardFetcher` отдаёт для неё пустой список, тесты заводят свои доски и удаляют их после прогона. `fixtures/greenhouse-airbnb-jobs.json` — снятый ответ доски Airbnb, урезанный до трёх вакансий.
