# Сервисы домена досок API

Домен забирает вакансии с досок компаний у провайдеров с открытым API и превращает каждую в
строку `vacancies`. Работа разбита на шаги, каждый шаг — метод сервиса Effect. Наружу из пакета
видны только сервисы и их слои; хранилища, клиенты провайдеров и вспомогательные функции —
внутри. Схема таблиц — [ingestion-schema](../ingestion-schema/README.md).

## Шаги

| Шаг | Сервис и метод | Что делает |
| --- | --- | --- |
| 1. Планирование | `BoardScheduler.tick` | Берёт доски, которые пора опросить, и ставит по заданию опроса на каждую. |
| 2. Опрос | `JobBoardProvider.listJobs` | Забирает у провайдера все открытые вакансии доски. |
| 3. Сверка | `ApiJobStore.reconcile` | Сверяет ответ со строками `api_jobs`: новые, изменённые, закрытые. |
| 4. Итог опроса | `BoardStore.recordRun` | Пишет `api_board_runs` и расписание доски. |
| 5. Извлечение | `ApiJobExtractor.extract` | Поля вакансии моделью по промпту досок; поля, которые доска даёт сама, переносит как есть. |
| 6. Места | `VacancyLocator.locate` | Места словами текста → гео-справочник. |
| 7. Запись | `VacancyStore.save` | Вакансия, места и пометка дубля. |

Шаги 2–4 собирает `BoardPipeline.run`, шаги 5–7 — `JobPipeline.run`.

## Пакеты и сервисы

@diagram components.mmd

| Пакет | Тег | Публичные сервисы | Внутренние сервисы |
| --- | --- | --- | --- |
| `@job-market/api-boards` | `pipeline` | `BoardScheduler`, `BoardPipeline`, `JobPipeline`, `BoardFetchQueue`, `JobParseQueue` | `BoardStore`, `ApiJobStore`, `JobBoardProvider`, `GreenhouseClient`, `ApiJobExtractor` |
| `@job-market/vacancies` | `domain` | `VacancyStore`, `VacancyLocator`, `OccupationCatalog` | — |
| `@job-market/db` | `domain` | `Db` | — |
| `apps/web` | `app` | — | `QueuesLive`, маршруты |

Кроме сервисов пакет экспортирует только их ошибки и типы входа и выхода методов. Исключение —
контракт вакансии в `@job-market/vacancies`: его схему и нормализаторы берут экстракторы всех
доменов. Слой каждого
сервиса — статическое поле `layer`; в его `R` остаётся только `Db`, его ставит `apps/web`.
Очереди — сервисы без слоя: реализацию `QueuesLive` даёт `apps/web`.

## `@job-market/api-boards`

Пайплайн досок API. Пакет решает, когда опрашивать доску, как сверять её вакансии и как разбирать
вакансию; сам ни во что не пишет мимо своих хранилищ и `VacancyStore`.

### Публичные сервисы

#### `BoardScheduler` — планировщик

`'@job-market/api-boards/BoardScheduler'` · зависит от `BoardStore`, `BoardFetchQueue` ·
зовёт маршрут `cron/api-boards`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `tick` | — | `{ queued }` — сколько досок поставлено | `DbError`, `EnqueueError` |

Берёт до 2000 досок с `next_run_at ≤ now` и сдвигает им `next_run_at`, затем ставит задания
`BoardFetchJob` с ключом `boardId:now`. Время — из `Clock`.

#### `BoardPipeline` — опрос доски

`'@job-market/api-boards/BoardPipeline'` · зависит от `BoardStore`, `ApiJobStore`,
`JobBoardProvider`, `VacancyStore`, `JobParseQueue` · зовёт маршрут `queues/api-board-fetch`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `run` | `boardId` | `BoardRun`: `status` `done`, `failed` или `skipped`; `inserted`, `updated`, `closed` | `DbError`, `EnqueueError` |

Шаги 2–4 и постановка заданий разбора. Сбой провайдера — не ошибка метода, а `status: 'failed'`
с записанным итогом опроса и паузой по `consecutive_failures`. Доски нет или она выключена —
`skipped`.

#### `JobPipeline` — разбор вакансии

`'@job-market/api-boards/JobPipeline'` · зависит от `ApiJobStore`, `ApiJobExtractor`,
`VacancyLocator`, `VacancyStore`, `JobParseQueue` · зовёт маршрут `queues/api-job-parse`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `run` | `JobParseJob`: `apiJobId`, `attempt` | `JobRun`: `status` `done`, `retrying`, `failed` или `skipped`; `vacancyId` у `done` | `DbError`, `EnqueueError` |

Шаги 5–7. `ExtractionError` и `GeoError` — не ошибки метода: строка возвращается в `pending`, повтор
ставится через 5, затем 10 минут; после третьей попытки — `failed`. Строку уже взял другой
разбор — `skipped`.

#### `BoardFetchQueue`, `JobParseQueue` — очереди

`'@job-market/api-boards/BoardFetchQueue'`, `'@job-market/api-boards/JobParseQueue'` · без слоя в
пакете, реализация — `QueuesLive` в `apps/web`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `enqueue` | задания: тело, ключ идемпотентности, пауза | — | `EnqueueError` |

Тела сообщений — `BoardFetchJob` (`boardId`) и `JobParseJob` (`apiJobId`, `attempt`); их схемы
`Schema` экспортируются для маршрутов.

### Внутренние сервисы

#### `BoardStore` — доски и их опросы

`'@job-market/api-boards/BoardStore'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `claimDue` | `limit` | доски к опросу; `next_run_at` уже сдвинут | `DbError` |
| `get` | `boardId` | доска или `undefined` | `DbError` |
| `recordRun` | `boardId`, итог опроса | — | `DbError` |

#### `ApiJobStore` — вакансии досок

`'@job-market/api-boards/ApiJobStore'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `reconcile` | доска, `ProviderJob[]` | id новых и изменённых строк, `vacancyId` закрытых | `DbError` |
| `claim` | `apiJobId` | строка с доской или `undefined` | `DbError` |
| `link` | `apiJobId`, `vacancyId` | — | `DbError` |
| `release` | `apiJobId`, `pending` или `failed`, ошибка | — | `DbError` |

#### `JobBoardProvider` — провайдер по доске

`'@job-market/api-boards/JobBoardProvider'` · зависит от `GreenhouseClient`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `listJobs` | доска: `provider`, `boardToken` | `ProviderJob[]` | `ProviderError` |

Выбирает клиента по `api_boards.provider` и приводит ответ к `ProviderJob`: `externalId`, `url`,
`title`, `location`, `content` в Markdown, `publishedAt`, `raw`.

#### `GreenhouseClient` — Greenhouse Job Board API

`'@job-market/api-boards/GreenhouseClient'` · зависит от `HttpClient` из `effect/http`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `fetchJobs` | `boardToken` | вакансии доски, разобранные `Schema` | `ProviderError` |

`GET /v1/boards/{token}/jobs?content=true`, таймаут 30 с.

#### `ApiJobExtractor` — поля вакансии с доски

`'@job-market/api-boards/ApiJobExtractor'` · зависит от `LanguageModel`, `OccupationCatalog`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `extract` | `ClaimedApiJob`: строка `api_jobs` с доской | `VacancyFields` — поля одной вакансии | `ExtractionError`, `DbError` |

Промпт свой у домена досок: вход — одна вакансия в структуре провайдера, а не сырой пост.
`title`, ссылку, дату и компанию доски модель не ищет, их переносит код. Модель заполняет
остальное по описаниям полей из контракта вакансии; профессию выбирает из `OccupationCatalog.tree`,
выбор сверяет `OccupationCatalog.resolve`. Ответ модели проходит `normalizeSalary`.

## `@job-market/vacancies`

Общая вакансия: контракт полей, запись, места, дубли. Ей пользуются пайплайны всех источников.

#### Контракт вакансии

Результат экстрактора любого домена — `VacancyFields`. Пакет даёт его так, чтобы промпты
доменов были независимы, а результат одинаков:

| Экспорт | Что это |
| --- | --- |
| `VacancyFields` | `Schema` полей вакансии; у каждого поля аннотация `description` — текст для промпта. |
| `Seniority`, `Workplace`, `EmploymentType`, `HiringParty`, `SalaryPeriod` | Справочники значений, `Schema.Literals`. |
| `PlaceWords` | Место словами текста: `raw`, страна, город, `remote`. |
| `normalizeSalary` | Чистая функция: вилка, валюта ISO 4217 и период из ответа модели, `undefined` у бессмыслицы. |

#### `VacancyStore` — запись вакансий

`'@job-market/vacancies/VacancyStore'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `save` | `VacancyDraft`: `vacancyId` или `null`, `source`, ссылка, дата, название источника, `companyId`, поля вакансии, места | `vacancyId`, `duplicateOfId` | `DbError` |
| `close` | `vacancyId[]` | — | `DbError` |

`save` вставляет новую вакансию или обновляет переданную, заменяет её места и ищет оригинал
среди открытых вакансий той же компании.

#### `VacancyLocator` — места вакансии

`'@job-market/vacancies/VacancyLocator'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `locate` | `PlaceWords[]` | места справочника и `isRemoteFromAnywhere` | `GeoError` |

#### `OccupationCatalog` — дерево профессий

`'@job-market/vacancies/OccupationCatalog'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `tree` | — | листья `occupations` с путём и описанием, для промпта | `DbError` |
| `resolve` | `occupationId` модели или `undefined` | `occupationId` листа или `root` | `DbError` |

## Ошибки

| Ошибка | Пакет | Когда |
| --- | --- | --- |
| `DbError` | `@job-market/db` | Сбой запроса к базе: `SqlError` или ошибка запроса drizzle. |
| `EnqueueError` | `@job-market/api-boards` | Очередь не приняла задания. |
| `ProviderError` | `@job-market/api-boards` | Сеть, таймаут, статус не 2xx или ответ не по схеме. |
| `ExtractionError` | `@job-market/api-boards` | Сбой модели, таймаут или ответ не по схеме. |
| `GeoError` | `@job-market/vacancies` | Сбой запроса к гео-справочнику. |

Ошибки — `Schema.TaggedError` с исходной ошибкой в `cause`. Сигнатуры на TypeScript — в `api.ts`
рядом с этим файлом.

## Опрос доски

@diagram fetch.mmd

`ApiJobStore.reconcile` сверяет ответ со строками доски:

| Вакансия в ответе | Строка в `api_jobs` | Итог |
| --- | --- | --- |
| есть | нет | новая строка `pending` |
| есть | есть, `published_at` в ответе новее | текст, `raw` и `published_at` обновлены, статус `pending` |
| есть | есть, не новее | без изменений |
| есть | есть, `closed_at` заполнен | `closed_at = NULL`, дальше как по строкам выше |
| нет | есть, открыта | `closed_at = now`; её `vacancy_id` попадает в `VacancyStore.close` |

`reconcile`, `VacancyStore.close` и `recordRun` идут одной транзакцией.

## Разбор вакансии

@diagram parse.mmd

- `claim` берёт строку одним запросом: `pending` или `processing` с `claimed_at` старше 15 минут.
- `save` и `link` идут одной транзакцией. У строки с `vacancy_id` повторный разбор обновляет ту же
  вакансию.
- Компания вакансии — `api_boards.company_id`.

## Очереди и расписание

| Топик или крон | Тело | Маршрут `apps/web` | Параллельно | Повторы очереди |
| --- | --- | --- | --- | --- |
| крон `0 * * * *` | — | `GET /api/cron/api-boards` | 1 | — |
| `api-board-fetch` | `BoardFetchJob` | `POST /api/queues/api-board-fetch` | 20 | 3, через 60 с |
| `api-job-parse` | `JobParseJob` | `POST /api/queues/api-job-parse` | 5 | 3, через 60 с |
