# Сервисы домена досок API

Домен забирает вакансии с досок компаний у провайдеров с открытым API и превращает каждую в
строку `vacancies`. Работа разбита на шаги, каждый шаг — метод сервиса Effect. Наружу из пакета
видны только сервисы и их слои. Внутри пакета сервис заводится только там, где есть внешняя
зависимость: сеть или модель. Запросы к базе — функции, которые пайплайн берёт в своём `make`. Схема таблиц — [ingestion-schema](../ingestion-schema/README.md).

## Очереди и база

- **Правда — в базе.** Что пора опросить и что пора разобрать, знают `api_boards.next_run_at` и
  `api_jobs.next_attempt_at`. Сообщение очереди только будит работу и несёт id.
- **Взять — значит сдвинуть время.** Работу берут одним `UPDATE … SET next_*_at = now() + …`
  по строкам, у которых время наступило. Второй запуск их уже не видит, отдельных меток «в работе»
  нет. Упавший обработчик ничего не держит: строка вернётся, когда наступит сдвинутое время.
- **Отправка — внутри транзакции.** Сообщения уходят в очередь до коммита. Не ушли — транзакция
  откатывается и время не сдвигается. Упал коммит после отправки — лишнее сообщение безвредно.
- **Шаги идемпотентны.** Повтор опроса и повтор разбора дают тот же результат, поэтому дубль
  сообщения лучше потери.

## Шаги

| Шаг | Где | Что делает |
| --- | --- | --- |
| 1. Планирование | `BoardScheduler.tick` | Берёт доски, которые пора опросить, и ставит по заданию опроса на каждую. |
| 2. Опрос | `BoardFetcher.fetchJobs` | Забирает у Greenhouse или Ashby все открытые вакансии доски. |
| 3. Сверка | `diffBoardJobs`, запрос `applyDiff` | Чистая функция решает, какие вакансии новые, изменённые и закрытые; запрос записывает решение в `api_jobs`. |
| 4. Итог опроса | запрос `recordRun` | Пишет `api_board_runs` и расписание доски. |
| 5. Извлечение | `ApiJobExtractor.extract` | Поля вакансии моделью по промпту досок; поля, которые доска даёт сама, переносит как есть. |
| 6. Места | `VacancyLocator.locate` | Места словами текста → гео-справочник. |
| 7. Запись | `VacancyStore.save` | Вакансия, места и пометка дубля. |

Шаги 2–4 собирает `BoardPipeline.run`, шаги 5–7 — `JobPipeline.run`.

## Пакеты и сервисы

@diagram components.mmd

| Пакет | Тег | Публичные сервисы | Внутренние сервисы |
| --- | --- | --- | --- |
| `@job-market/api-boards` | `pipeline` | `BoardScheduler`, `BoardPipeline`, `JobPipeline`, `BoardFetchQueue`, `JobParseQueue` | `BoardFetcher`, `ApiJobExtractor` |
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

`'@job-market/api-boards/BoardScheduler'` · зависит от `Db`, `BoardFetchQueue` ·
зовёт маршрут `cron/api-boards`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `tick` | — | `{ boards, jobs }` — сколько досок и вакансий поставлено | `DbError`, `EnqueueError` |

Одна транзакция: `claimDueBoards` берёт до 2000 досок и сдвигает им `next_run_at` на интервал,
задания `BoardFetchJob` уходят в очередь, затем коммит. Той же транзакцией `listDueJobs` находит
строки `api_jobs` с наступившим `next_attempt_at` — их сообщения потерялись или разбор упал — и
ставит по ним `JobParseJob`. Время — из `Clock`.

```sql
UPDATE api_boards SET next_run_at = now() + interval_minutes * interval '1 minute'
WHERE id IN (
  SELECT id FROM api_boards WHERE enabled AND next_run_at <= now()
  ORDER BY next_run_at LIMIT 2000
  FOR UPDATE SKIP LOCKED
) RETURNING id;
```

`SKIP LOCKED` нужен, чтобы второй запуск не ждал первого: те же строки он не возьмёт и без него.

#### `BoardPipeline` — опрос доски

`'@job-market/api-boards/BoardPipeline'` · зависит от `Db`, `BoardFetcher`, `VacancyStore`,
`JobParseQueue` · зовёт маршрут `queues/api-board-fetch`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `run` | `boardId` | `BoardRun`: `status` `done`, `failed` или `skipped`; `inserted`, `updated`, `closed` | `DbError`, `EnqueueError` |

Шаги 2–4 и постановка заданий разбора. `next_run_at` доски уже сдвинут планировщиком, поэтому
удачный опрос его не трогает и обнуляет `consecutive_failures`. Сбой `BoardFetcher` — не ошибка
метода, а `status: 'failed'`: счётчик растёт, `next_run_at = now() + min(интервал ·
2^consecutive_failures, 24 ч)`. Доски нет или она выключена — `skipped`.

#### `JobPipeline` — разбор вакансии

`'@job-market/api-boards/JobPipeline'` · зависит от `Db`, `ApiJobExtractor`,
`VacancyLocator`, `VacancyStore`, `JobParseQueue` · зовёт маршрут `queues/api-job-parse`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `run` | `JobParseJob`: `apiJobId` | `JobRun`: `status` `done`, `retrying`, `failed` или `skipped`; `vacancyId` у `done` | `DbError`, `EnqueueError` |

Шаги 5–7. `ExtractionError` и `GeoError` — не ошибки метода: `next_attempt_at` сдвигается на 5,
затем 10 минут, и в той же транзакции уходит `JobParseJob` с такой же паузой; после третьей
попытки — `failed`. Строку уже взял другой разбор или её время не наступило — `skipped`.

#### `BoardFetchQueue`, `JobParseQueue` — очереди

`'@job-market/api-boards/BoardFetchQueue'`, `'@job-market/api-boards/JobParseQueue'` · без слоя в
пакете, реализация — `QueuesLive` в `apps/web`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `enqueue` | задания: тело, ключ идемпотентности, пауза | — | `EnqueueError` |

Тела сообщений — `BoardFetchJob` (`boardId`) и `JobParseJob` (`apiJobId`); их схемы
`Schema` экспортируются для маршрутов.

### Внутренние сервисы

#### `BoardFetcher` — опрос доски

`'@job-market/api-boards/BoardFetcher'` · зависит от `HttpClient` из `effect/http`, его слой
ставит сам

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `fetchJobs` | доска: `provider`, `boardToken` | `BoardJob[]` | `BoardFetchError` |

Выбирает функцию провайдера по `api_boards.provider` и приводит ответ к `BoardJob`: `externalId`,
`url`, `title`, `location`, `content` в Markdown, `publishedAt`, `raw`. Новый провайдер — новая
функция и ветка выбора, не новый сервис.

| Провайдер | Запрос | Особенности |
| --- | --- | --- |
| `greenhouse` | `GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true` | — |
| `ashby` | `GET api.ashbyhq.com/posting-api/job-board/{адрес}?includeCompensation=true` | Вакансии с `isListed: false` не берутся. Зарплата идёт в текст, только если доска её показывает (`shouldDisplayCompensationOnJobPostings`). Названия компании в ответе нет: компания вакансии — `api_boards.company_id`. |

Таймаут запроса — 30 с.

#### `ApiJobExtractor` — поля вакансии с доски

`'@job-market/api-boards/ApiJobExtractor'` · зависит от `LanguageModel`, `OccupationCatalog`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `extract` | `ClaimedApiJob`: строка `api_jobs` с доской | `VacancyFields` — поля одной вакансии | `ExtractionError`, `DbError` |

Промпт свой у домена досок: вход — одна вакансия в структуре провайдера, а не сырой пост.
`title`, ссылку, дату и компанию доски модель не ищет, их переносит код. Модель заполняет
остальное по описаниям полей из контракта вакансии; профессию выбирает из `OccupationCatalog.tree`,
выбор сверяет `OccupationCatalog.resolve`. Ответ модели проходит `normalizeSalary`.

### Запросы и сверка

Не сервисы: `make*` берёт `Db` в `make` пайплайна и возвращает функции с `R = never`.

| Функция | Что делает | Кто зовёт |
| --- | --- | --- |
| `makeBoardQueries.claimDueBoards` | До `limit` досок с `next_run_at ≤ now`, сдвигает им `next_run_at` на интервал. | `BoardScheduler` |
| `makeApiJobQueries.listDueJobs` | Id строк `pending` с `next_attempt_at ≤ now`. | `BoardScheduler` |
| `makeBoardQueries.get` | Доска по id или `undefined`. | `BoardPipeline` |
| `makeBoardQueries.recordRun` | Строка `api_board_runs` и счётчик сбоев; при сбое — пауза в `next_run_at`. | `BoardPipeline` |
| `makeApiJobQueries.listForBoard` | Строки `api_jobs` доски: `externalId`, `publishedAt`, `closedAt`, `vacancyId`. | `BoardPipeline` |
| `diffBoardJobs` | Чистая функция: сохранённые строки и ответ доски → `BoardJobsDiff`. | `BoardPipeline` |
| `makeApiJobQueries.applyDiff` | Записывает `BoardJobsDiff`, возвращает id строк к разбору. | `BoardPipeline` |
| `makeApiJobQueries.claim` | Берёт строку `pending` с наступившим `next_attempt_at`: сдвигает его на 15 минут и прибавляет `attempts`. | `JobPipeline` |
| `makeApiJobQueries.link` | Ставит строке `vacancy_id`, `done` и `next_attempt_at = NULL`. | `JobPipeline` |
| `makeApiJobQueries.release` | После сбоя: новое `next_attempt_at` или `failed` с ошибкой. | `JobPipeline` |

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
| `BoardFetchError` | `@job-market/api-boards` | Сеть, таймаут, статус не 2xx или ответ провайдера не по схеме. |
| `ExtractionError` | `@job-market/api-boards` | Сбой модели, таймаут или ответ не по схеме. |
| `GeoError` | `@job-market/vacancies` | Сбой запроса к гео-справочнику. |

Ошибки — `Schema.TaggedError` с исходной ошибкой в `cause`. Сигнатуры на TypeScript — в `api.ts`
рядом с этим файлом.

## Опрос доски

@diagram fetch.mmd

`diffBoardJobs` сверяет ответ со строками доски:

| Вакансия в ответе | Строка в `api_jobs` | Итог |
| --- | --- | --- |
| есть | нет | новая строка `pending` |
| есть | есть, `published_at` в ответе новее | текст, `raw` и `published_at` обновлены, статус `pending` |
| есть | есть, не новее | без изменений |
| есть | есть, `closed_at` заполнен | `closed_at = NULL`, дальше как по строкам выше |
| нет | есть, открыта | `closed_at = now`; её `vacancy_id` попадает в `VacancyStore.close` |

`applyDiff`, `VacancyStore.close`, `recordRun` и отправка `JobParseJob` идут одной транзакцией.

## Разбор вакансии

@diagram parse.mmd

- `claim` берёт строку тем же приёмом, что планировщик доски: `UPDATE … SET next_attempt_at =
  now() + 15 min WHERE id = $1 AND status = 'pending' AND next_attempt_at <= now()`. Упавший
  разбор вернёт строку через 15 минут, её подберёт очередь или следующий `tick`.
- `save` и `link` идут одной транзакцией. У строки с `vacancy_id` повторный разбор обновляет ту же
  вакансию.
- Компания вакансии — `api_boards.company_id`.

## Очереди и расписание

| Топик или крон | Тело | Маршрут `apps/web` | Параллельно | Повторы очереди |
| --- | --- | --- | --- | --- |
| крон `0 * * * *` | — | `GET /api/cron/api-boards` | 1 | — |
| `api-board-fetch` | `BoardFetchJob` | `POST /api/queues/api-board-fetch` | 20 | 3, через 60 с |
| `api-job-parse` | `JobParseJob` | `POST /api/queues/api-job-parse` | 5 | 3, через 60 с |
