# `@job-market/api-boards`

Забирает все открытые вакансии с досок компаний у провайдеров с открытым API и сохраняет их в `api_boards.raw_jobs`.

## Граница

| Отвечает                                                                   | Не отвечает (кто отвечает)                                        |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| опрос доски провайдера и перевод ответа в строку `raw_jobs`, `contentHash` | таблицы `boards`, `raw_jobs` и сид-доски — `@job-market/database` |
| запись вакансий доски в `raw_jobs`                                         | расписание запуска и доступ к нему — крон `apps/web`              |
| выбор досок для опроса: все включённые                                     | пул базы и `DATABASE_URL` — `Db.layer`, его ставит рантайм крона  |

Наружу видны `runBoardPipeline`, его итог и ошибки и `BoardFetcher` — его слой ставит рантайм точки входа. Запросы к базе (`listEnabledBoards`, `upsertBoardRawJobs`) — внутренние.

## API

| Что                                                                                                               | Зачем / контракт                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runBoardPipeline()` → `Effect<BoardPipelineRun, BoardFetchError \| EffectDrizzleQueryError, BoardFetcher \| Db>` | по очереди опрашивает включённые доски и пишет их вакансии в `raw_jobs`; итог — `boards` (сколько досок опрошено), `fetched` (сколько вакансий отдали доски), `inserted` (сколько из них новых для `raw_jobs`) и `polls` — `BoardPoll` по каждой доске с теми же числами и `durationMs` |
| `BoardFetchError`                                                                                                 | доску не удалось прочитать целиком: `provider`, `url` и исходная ошибка в `cause`                                                                                                                                                                                                       |
| `BoardFetcher.layer`                                                                                              | готов к запуску: HTTP-клиент (`FetchHttpClient`) ставит сам                                                                                                                                                                                                                             |

Ошибка запроса drizzle приходит как есть.

## Устройство

- `src/board-fetcher.ts` — `BoardFetcher.fetchJobs(board)` выбирает функцию провайдера по `boards.provider`. `src/greenhouse.ts` — функция Greenhouse `fetchGreenhouseJobs`, сама берёт `HttpClient`; `BoardFetcher` берёт его в `make` и подставляет в `fetchJobs`.
- `src/board-pipeline.ts` — `runBoardPipeline`: функция, а не сервис; берёт `BoardFetcher` и зовёт запросы `listEnabledBoards` и `upsertBoardRawJobs` из того же файла, которые сами делают `yield* Db`. Сервис здесь только `BoardFetcher`: он ходит в сеть, и тест подменяет его подделкой.
- `src/board-job.ts` — `BoardRawJob`, `contentHashOf` и `BoardFetchError`. `BoardRawJob` — схема ещё не сохранённой строки `raw_jobs` без `board_id`: поля берутся из схемы таблицы (`createSelectSchema` из `drizzle-orm/effect-schema`), поэтому отдельного типа вакансии доски нет, а `upsertBoardRawJobs` пишет её как есть, добавив `boardId`.
- **Схема провайдера переводит ответ сразу в `BoardRawJob`:** у Greenhouse это `GreenhouseRawJob` в `src/greenhouse.ts` — объект вакансии из ответа → `BoardRawJob`. Перевод только в одну сторону: строку обратно в ответ провайдера не собрать, кодирование запрещено. Схема берёт на вход объект как есть, а не разобранный, чтобы в `raw` попал весь ответ, включая поля, которые мы не читаем.

## Правила

- **Список всегда полный.** Любой сбой опроса — `BoardFetchError`, а не пустой список: сеть, таймаут 30 с на запрос вместе с чтением тела, статус не 2xx, редирект, ответ не по схеме, адрес доски без токена, провайдер без функции опроса. Редирект не следуется (`redirect: 'manual'`): неверный токен у провайдера может увести на сайт продукта, и пустая страница сошла бы за пустую доску.
- **`contentHash` — SHA-256 от JSON-массива полей в этом порядке:** `url`, `title`, `locations`, `content`, `publishedAt` (ISO), `expiresAt` (ISO или `null`), `workplace`, зарплата (`[salaryMin, salaryMax, salaryCurrency, salaryPeriod]` или `null`, если все четыре `null`). Это поля, которые получит экстрактор. `externalId` — ключ строки, `raw` меняется без смены вакансии, поэтому в хеш они не входят. Сверка доски должна считать хеш той же формулой (`contentHashOf`), иначе все строки сочтутся изменёнными.
- **Upsert по `(board_id, external_id)` обновляет только поля `BoardRawJob`: поля вакансии, `raw` и `content_hash`.** `status`, `attempts`, `vacancy_id`, `closed_at`, `last_error`, `processed_at` не трогает: их ведут разбор вакансии и сверка.
- **Доски опрашиваются по очереди, сбой одной прерывает весь опрос.** Следующие доски в этом запуске не опрашиваются, уже записанные вакансии остаются.
- **Каждая опрошенная доска — одна запись лога `API board polled`** с полями `BoardPoll` (`boardId`, `provider`, `url`, `fetched`, `inserted`, `durationMs`): по ним строится мониторинг досок, и запись появляется, даже если следующая доска сорвёт запуск.
- **`inserted` — строки, которых в `raw_jobs` не было:** upsert возвращает `xmax = 0`, у вставленной строки он ноль, у обновлённой — нет. Обновлённые не считаются отдельно: upsert обновляет каждую уже известную строку, поэтому их число — `fetched − inserted`.

### Greenhouse

- **Адрес доски — `boards.greenhouse.io/{token}` или `job-boards.greenhouse.io/{token}`,** запрос — `GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`. Путь из нескольких частей или другой хост — `BoardFetchError`.
- **`publishedAt` — `first_published`, не `updated_at`:** `updated_at` меняется от правок в Greenhouse, а нужна дата публикации. `expiresAt` — `application_deadline`.
- **Места — `name` у `offices[]`:** `location` офиса часто `null`, а `name` есть всегда.
- **`content` раскодируется из HTML-сущностей, затем переводится в Markdown** (`entities`, `turndown`): Greenhouse отдаёт HTML экранированным (`&lt;p&gt;`).
- **`workplace` и поля зарплаты — `null`:** формат места работы и зарплаты у Greenhouse не общий, а в своих полях каждой компании. Список Greenhouse отдаёт только открытые вакансии, поэтому признака закрытой вакансии у него нет.

## Ограничения

`runBoardPipeline` — минимальная версия опроса из `docs/architecture/api-boards-services/README.md`:

- **Нет сверки.** Вакансии, пропавшие с доски, остаются в `raw_jobs` открытыми: `closed_at` никто не ставит.
- **Нет расписания доски и учёта сбоев.** `runBoardPipeline` не принимает `boardId` от планировщика и сам берёт включённые доски; `fetch_runs`, `consecutive_failures` и `next_run_at` не пишутся. Сбой опроса — ошибка функции.
- **Нет постановки разбора.** `runBoardPipeline` не зависит от `VacancyStore` и `JobParseQueue`: строки остаются в `pending`.
- **Вакансии доски пишутся одним `INSERT`.** Доска больше примерно 4 тыс. вакансий упрётся в лимит параметров Postgres (65 535).

## Зависимости

- Использует: `@job-market/database` (таблицы `boards`, `raw_jobs`, `Db`); внешние: `effect` (`HttpClient`, `Schema`), `drizzle-orm` (запросы), `entities` (HTML-сущности), `turndown` (HTML в Markdown).
- Используют: `apps/web` (роут `GET /api/cron/api-boards`).

## Команды

| Команда                                     | Что делает                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm --filter @job-market/api-boards test` | разбор снятого ответа Greenhouse и запись в `raw_jobs` на тестовой базе |

Тесты на базе — да. В тестовой базе уже есть сид-доска Airbnb: подменённый `BoardFetcher` отдаёт для неё пустой список, тесты заводят свои доски и удаляют их после прогона. `fixtures/greenhouse-airbnb-jobs.json` — снятый ответ доски Airbnb, урезанный до трёх вакансий.
