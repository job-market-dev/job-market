# Сервисы домена досок API

Домен собирает вакансии с досок компаний у провайдеров с открытым API и превращает каждую в строку
`vacancies`. Логика домена — пакет `@job-market/api-boards`; доступ к таблицам — `@job-market/db`;
извлечение полей и места — пакеты ядра. Точки входа — три маршрута `apps/web` на Vercel: крон и две
очереди. Схема таблиц — [ingestion-schema](../ingestion-schema/README.md).

## Пакеты

| Пакет | Путь | Отвечает за | Зависит от |
| --- | --- | --- | --- |
| `@job-market/api-boards` | `packages/api-boards` | Планирование опросов, опрос доски, клиенты провайдеров, разбор вакансии. Решает, что писать; в очереди не отправляет, а возвращает задания. | `db`, `extractor`, `geo`, `http-client`, `logger` |
| `@job-market/db` | `packages/db` | Таблицы и запросы: папка `src/api-boards` — доски, их вакансии и опросы; папка `src/vacancy` — запись вакансии и дубли. Ничего не решает, пишет переданное. | `drizzle-orm`, `pg` |
| `@job-market/extractor` | `packages/extractor` | Поля вакансии моделью по тексту и дереву профессий. | `ai`, `zod` |
| `@job-market/geo` | `packages/geo` | Сведение мест к гео-справочнику. | `db` |
| `@job-market/http-client` | `packages/http-client` | HTTP-запросы с таймаутом и ошибками значением. | — |
| `apps/web` | `apps/web` | Маршруты крона и очередей, отправка заданий в Vercel Queues. | `api-boards`, `db`, `@vercel/queue` |

## Компоненты

@diagram components.mmd

Сигнатуры на TypeScript — в `api.ts` рядом с этим файлом.

## Компоненты по пакетам

### `apps/web`

Точки входа на Vercel. Проверяют вход, зовут пакет домена и отправляют задания в очереди.

#### `cron api-boards` — тик планировщика

Раз в час ставит задания опроса досок, которые пора опросить.

- **Вызывает:** Vercel Cron, `0 * * * *`
- **Принимает:** `GET /api/cron/api-boards` с секретом крона
- **Возвращает:** `200` и число поставленных заданий; `500` при сбое базы или очереди
- **Зовёт:** `planBoards`, `sendApiBoardJobs` в топик `api-board-fetch`

#### `queue api-board-fetch` — обработчик опроса

- **Вызывает:** Vercel Queues, топик `api-board-fetch`
- **Принимает:** сообщение `BoardFetchJob`: `v: 1`, `boardId`
- **Возвращает:** подтверждение сообщения; ошибка — очередь повторит до 3 раз через 60 с
- **Зовёт:** `fetchBoard`, `sendApiBoardJobs` в топик `api-job-parse`

#### `queue api-job-parse` — обработчик разбора

- **Вызывает:** Vercel Queues, топик `api-job-parse`
- **Принимает:** сообщение `JobParseJob`: `v: 1`, `apiJobId`, `attempt`
- **Возвращает:** подтверждение сообщения; ошибка — очередь повторит до 3 раз через 60 с
- **Зовёт:** `parseJob`, при `retrying` — `sendApiBoardJobs` с паузой

#### `sendApiBoardJobs` — отправка заданий

- **Вызывает:** три маршрута выше
- **Принимает:** топик и список заданий: тело, ключ идемпотентности, пауза в секундах
- **Возвращает:** ничего; `Error`, если очередь не приняла часть пачки
- **Пишет:** сообщения в Vercel Queues, пачками по 100

### `@job-market/api-boards`

Логика домена: когда опрашивать, как сверять, как разбирать. В очереди не отправляет, а возвращает
задания вызывающему. Логгер импортирует сам. Сбой внешнего сервиса — результат со статусом,
`Error` — только сбой базы.

#### `planBoards` — планировщик

Выбирает доски, которые пора опросить, и превращает их в задания опроса.

- **Вызывает:** `cron api-boards`
- **Принимает:** `now: Date`, `limit` (по умолчанию 2000)
- **Возвращает:** задания `BoardFetchJob` с ключом `boardId:now`
- **Ошибки:** сбой базы — `Error`
- **Зовёт:** `claimDueBoards`

#### `fetchBoard` — опросчик доски

Читает одну доску у провайдера и сверяет её вакансии с базой.

- **Вызывает:** `queue api-board-fetch`
- **Принимает:** `boardId: string`, `now: Date`, клиенты провайдеров
- **Возвращает:** `status` (`done`, `failed`, `skipped`); счётчики `inserted`, `updated`, `closed`; задания разбора `JobParseJob` с ключом `apiJobId:0`
- **Ошибки:** сбой провайдера — `failed`; доски нет или она выключена — `skipped`; сбой базы — `Error`
- **Читает:** `api_boards`
- **Пишет:** `api_jobs`, `vacancies.closed_at`, `api_board_runs`, расписание доски
- **Зовёт:** `getBoard`, `greenhouseClient.listJobs`, `syncBoardJobs`, `recordBoardRun`

#### `greenhouseClient` — клиент Greenhouse

Достаёт все открытые вакансии доски одним запросом и приводит их к одной форме.

- **Вызывает:** `fetchBoard` через `createProviders(http)` по `api_boards.provider`
- **Принимает:** `boardToken: string`
- **Возвращает:** список `ProviderJob`: `externalId`, `url`, `title`, `location`, `content` в Markdown, `publishedAt`, `raw`
- **Ошибки:** сеть, таймаут, статус не 2xx, ответ не по схеме — `ProviderError`
- **Пишет:** ничего
- **Зовёт:** `createHttpClient`, `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`

#### `parseJob` — разборщик вакансии

Превращает одну строку `api_jobs` в вакансию.

- **Вызывает:** `queue api-job-parse`
- **Принимает:** `apiJobId: string`, `attempt: number`, `now: Date`, модель (необязательно)
- **Возвращает:** `done` с `vacancyId` и `duplicateOfId`; `retrying` с заданием повтора; `failed`; `skipped`
- **Ошибки:** сбой модели или гео — `retrying` (пауза 5, затем 10 минут), после 3 попыток — `failed`; строку уже взяли — `skipped`; сбой базы — `Error`
- **Читает:** `api_jobs`, `api_boards`, `occupations`
- **Пишет:** `vacancies`, `vacancy_locations`, `api_jobs.vacancy_id` и статус разбора
- **Зовёт:** `claimApiJob`, `listOccupations`, `toModelInput`, `extract`, `locateVacancies`, `saveVacancy`, `linkApiJob`, `releaseApiJob`

#### `toModelInput` — вход экстрактора

- **Вызывает:** `parseJob`
- **Принимает:** строку `api_jobs` и её доску
- **Возвращает:** текст для модели: название, место, компания доски, описание, ссылка, дата
- **Ошибки:** нет

### `@job-market/db`, папка `src/api-boards`

Запросы к таблицам домена. Ничего не решают, пишут переданное. Сбой базы — `Error` значением,
у функций, которые пишут в транзакции вызывающего, — исключение drizzle, оно откатывает транзакцию.

#### `claimDueBoards` — взять доски к опросу

- **Вызывает:** `planBoards`
- **Принимает:** `now`, `limit`
- **Возвращает:** доски: `id`, `provider`, `boardToken`
- **Пишет:** `api_boards.next_run_at = now + interval_minutes`, одним запросом с `FOR UPDATE SKIP LOCKED`

#### `getBoard` — прочитать доску

- **Вызывает:** `fetchBoard`
- **Принимает:** `id`
- **Возвращает:** строку `api_boards` или `undefined`

#### `syncBoardJobs` — сверить вакансии доски

- **Вызывает:** `fetchBoard`, в транзакции вызывающего
- **Принимает:** `boardId`, список `ProviderJob`, `now`
- **Возвращает:** `inserted`, `updated`, `closed`, id строк, ставших `pending`
- **Пишет:** `api_jobs` по таблице «Сверка ответа»; `vacancies.closed_at` закрытых; `api_boards.published_after`

#### `recordBoardRun` — итог опроса

- **Вызывает:** `fetchBoard`
- **Принимает:** `boardId`, поля расписания, итог: `status`, `inserted`, `error`, `startedAt`
- **Возвращает:** ничего
- **Пишет:** строку `api_board_runs` и расписание `api_boards` одной транзакцией

#### `claimApiJob` — взять вакансию в разбор

- **Вызывает:** `parseJob`
- **Принимает:** `id`, `now`, `staleBefore` (now − 15 минут)
- **Возвращает:** строку `api_jobs` с доской или `undefined`, если она не `pending` и не зависла
- **Пишет:** `status = 'processing'`, `attempts + 1`, `claimed_at = now`

#### `linkApiJob` — завершить разбор

- **Вызывает:** `parseJob`, в транзакции с `saveVacancy`
- **Принимает:** `id`, `vacancyId`, `now`
- **Пишет:** `vacancy_id`, `status = 'done'`, `processed_at`

#### `releaseApiJob` — неудачная попытка

- **Вызывает:** `parseJob`
- **Принимает:** `id`, `status` (`pending` или `failed`), текст ошибки, `now`
- **Пишет:** `status`, `last_error`; у `failed` — `processed_at`

### `@job-market/db`, папка `src/vacancy`

Запись вакансии, общая для всех источников.

#### `saveVacancy` — записать вакансию

Вставляет или обновляет вакансию с местами и помечает дубль.

- **Вызывает:** `parseJob`, в транзакции вызывающего
- **Принимает:** `vacancyId` (NULL — новая), `source`, `sourceUrl`, `sourceName`, `postedAt`, `companyId`, поля экстрактора, места справочника
- **Возвращает:** `vacancyId`, `duplicateOfId`
- **Читает:** открытые `vacancies` той же компании — поиск оригинала
- **Пишет:** `vacancies`, `vacancy_locations` (прежние места заменяются)

### Пакеты ядра

Уже есть в проекте, домен их только зовёт.

#### `extract` — `@job-market/extractor`

- **Принимает:** текст вакансии, дерево профессий
- **Возвращает:** поля вакансии с местами словами текста
- **Ошибки:** сбой модели, таймаут, ответ не по схеме — `ExtractionError`

#### `locateVacancies` — `@job-market/geo/server`

- **Принимает:** места словами текста
- **Возвращает:** места справочника: регион, страна, город, итог распознавания
- **Ошибки:** сбой запроса к справочнику — `GeoQueryError`

#### `createHttpClient` — `@job-market/http-client`

- **Принимает:** базовый URL, таймаут
- **Возвращает:** клиента с запросами, ошибки которых — значения: `HttpNetworkError`, `HttpStatusError`, `HttpInvalidResponseError`

## Опрос доски

@diagram fetch.mmd

`syncBoardJobs` сверяет ответ со строками доски:

| Вакансия в ответе | Строка в `api_jobs` | Итог |
| --- | --- | --- |
| есть | нет | новая строка `pending` |
| есть | есть, `published_at` в ответе новее | текст, `raw` и `published_at` обновлены, статус `pending` |
| есть | есть, не новее | без изменений |
| есть | есть, `closed_at` заполнен | `closed_at = NULL`, дальше как по строкам выше |
| нет | есть, открыта | `closed_at = now` у строки и у её вакансии |

`syncBoardJobs` и `recordBoardRun` идут одной транзакцией. Курсор `published_after` — самая
поздняя `published_at` в ответе. Ошибка клиента — итог `failed`: строка `api_board_runs` с
ошибкой, `consecutive_failures + 1`, `next_run_at = now + min(interval_minutes · 2^n, 24 ч)`.

## Разбор вакансии

@diagram parse.mmd

- `claimApiJob` берёт строку одним запросом: `pending` или `processing` с `claimed_at` старше 15
  минут. Иначе `parseJob` возвращает `skipped`.
- `saveVacancy` и `linkApiJob` идут одной транзакцией. У строки с `vacancy_id` повторный разбор
  обновляет ту же вакансию.
- Компания вакансии — `api_boards.company_id`.
- `extract` или `locateVacancies` вернули `Error`: `releaseApiJob` с `pending` и повтор через 5,
  затем 10 минут; после третьей попытки — `failed`. Ключ повтора — `apiJobId:attempt`.

## Очереди и расписание

| Топик или крон | Тело | Маршрут | Параллельно | Повторы очереди |
| --- | --- | --- | --- | --- |
| крон `0 * * * *` | — | `GET /api/cron/api-boards` | 1 | — |
| `api-board-fetch` | `BoardFetchJob` | `POST /api/queues/api-board-fetch` | 20 | 3, через 60 с |
| `api-job-parse` | `JobParseJob` | `POST /api/queues/api-job-parse` | 5 | 3, через 60 с |
