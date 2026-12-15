# Сервисы домена досок API

Домен забирает вакансии с досок компаний у провайдеров с открытым API и превращает каждую в
строку `vacancies`. Работа разбита на шаги, каждый шаг — метод сервиса Effect. Наружу из пакета
видны только сервисы и их слои. Внутри пакета сервис заводится только там, где есть внешняя
зависимость: сеть или модель. Запросы к базе — обычные функции `Effect.fn`, которые сами делают `yield* Db`. Схема таблиц — [ingestion-schema](../schema/README.md): таблицы
домена `boards`, `raw_jobs` и `fetch_runs` лежат в схеме Postgres `api_boards`.

## Очереди и база

- **Расписание досок — в базе.** Когда опросить доску, знает `boards.next_run_at`. Взять
  доску — значит сдвинуть это время одним `UPDATE`: второй запуск её уже не видит, меток «в
  работе» нет.
- **Повторы разбора — у очереди.** Сколько раз пробовали и когда пробовать снова, знает Vercel
  Queues (`deliveryCount`, колбэк `retry`). В базе только итог разбора: `pending`, `done`, `failed`.
- **Отправка — внутри транзакции.** Сообщения уходят в очередь до коммита. Не ушли — транзакция
  откатывается. Упал коммит после отправки — лишнее сообщение безвредно.
- **Шаги идемпотентны.** Повтор опроса и повтор разбора дают тот же результат, поэтому дубль
  сообщения лучше потери.

## Шаги

| Шаг | Где | Что делает |
| --- | --- | --- |
| 1. Планирование | `BoardScheduler.tick` | Берёт доски, которые пора опросить, и ставит по заданию опроса на каждую. |
| 2. Опрос | `BoardFetcher.fetchJobs` | Забирает у Greenhouse или Ashby все открытые вакансии доски. |
| 3. Сверка | `diffBoardJobs`, запрос `applyBoardJobsDiff` | Чистая функция решает, какие вакансии новые, изменённые и закрытые; запрос записывает решение в `raw_jobs`. |
| 4. Итог опроса | запрос `recordBoardRun` | Пишет `fetch_runs` и расписание доски. |
| 5. Извлечение | `RawJobExtractor.extract` | Поля вакансии моделью по промпту досок; поля, которые доска даёт сама, переносит как есть. |
| 6. Места | `VacancyLocator.locate` | Места словами текста → гео-справочник. |
| 7. Запись | `VacancyStore.save` | Вакансия, места и пометка дубля. |

Шаги 2–4 собирает `BoardPipeline.run`, шаги 5–7 — `JobPipeline.run`.

## Пакеты и сервисы

```mermaid
flowchart TB
  cron(["Vercel Cron"])
  qf(["Vercel Queues<br/><small>api-board-fetch</small>"])
  qp(["Vercel Queues<br/><small>api-job-parse</small>"])
  gh(["Greenhouse API<br/>Ashby API"])
  llm(["Модель"])

  subgraph web["apps/web · app"]
    direction LR
    rCron["<b>route cron/api-boards</b>"]
    rFetch["<b>route queues/api-board-fetch</b>"]
    rParse["<b>route queues/api-job-parse</b>"]
    qLayer["<b>QueuesLive</b><br/><small>слой BoardFetchQueue, JobParseQueue</small>"]
  end

  subgraph boards["@job-market/api-boards · pipeline"]
    direction TB
    subgraph pub["публичные сервисы"]
      direction LR
      scheduler["<b>BoardScheduler</b><br/><small>tick</small>"]
      boardPipe["<b>BoardPipeline</b><br/><small>run</small>"]
      jobPipe["<b>JobPipeline</b><br/><small>run</small>"]
    end
    subgraph int["внутренние сервисы"]
      direction LR
      fetcher["<b>BoardFetcher</b><br/><small>fetchJobs</small>"]
      extractor["<b>RawJobExtractor</b><br/><small>extract · свой промпт</small>"]
    end
    queries["<b>запросы</b><br/><small>функции с yield* Db · diffBoardJobs</small>"]
  end

  subgraph vac["@job-market/vacancies · domain"]
    direction LR
    locator["<b>VacancyLocator</b><br/><small>locate</small>"]
    vstore["<b>VacancyStore</b><br/><small>save · close</small>"]
    occ["<b>OccupationCatalog</b><br/><small>tree · resolve</small>"]
    contract["<b>контракт VacancyFields</b><br/><small>схема · справочники · normalizeSalary</small>"]
  end

  subgraph dbp["@job-market/database · domain"]
    db["<b>Db</b>"]
  end

  cron --> rCron --> scheduler
  qf --> rFetch --> boardPipe
  qp --> rParse --> jobPipe
  scheduler --> queries
  scheduler -. "BoardFetchQueue" .-> qLayer
  boardPipe --> fetcher --> gh
  boardPipe --> queries
  boardPipe --> vstore
  boardPipe -. "JobParseQueue" .-> qLayer
  jobPipe --> queries
  jobPipe --> extractor --> llm
  extractor --> occ
  extractor -. "схема полей" .-> contract
  jobPipe --> locator
  jobPipe --> vstore
  qLayer --> qf & qp
  queries & vstore & locator & occ --> db
```

| Пакет | Тег | Публичные сервисы | Внутренние сервисы |
| --- | --- | --- | --- |
| `@job-market/api-boards` | `pipeline` | `BoardScheduler`, `BoardPipeline`, `JobPipeline`, `BoardFetchQueue`, `JobParseQueue` | `BoardFetcher`, `RawJobExtractor` |
| `@job-market/vacancies` | `domain` | `VacancyStore`, `VacancyLocator`, `OccupationCatalog` | — |
| `@job-market/database` | `domain` | `Db` | — |
| `apps/web` | `app` | — | `QueuesLive`, маршруты |

Кроме сервисов пакет экспортирует только их ошибки и типы входа и выхода методов. Исключение —
контракт вакансии в `@job-market/vacancies`: его схему и нормализаторы берут экстракторы всех
доменов. Слой каждого сервиса — статическое поле `layer`. Модель, HTTP-клиент и сервисы своего
и доменного пакета слой ставит сам; в его `R` остаются только `Db` и очереди, их ставит
`apps/web`. Очереди — сервисы без слоя: реализацию `QueuesLive` даёт `apps/web`.

## `@job-market/api-boards`

Пайплайн досок API. Пакет решает, когда опрашивать доску, как сверять её вакансии и как разбирать
вакансию; сам ни во что не пишет мимо своих хранилищ и `VacancyStore`.

### Публичные сервисы

#### `BoardScheduler` — планировщик

`'@job-market/api-boards/BoardScheduler'` · зависит от `Db`, `BoardFetchQueue` ·
зовёт маршрут `cron/api-boards`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `tick` | — | `{ queued }` — сколько досок поставлено | `EffectDrizzleQueryError`, `EnqueueError` |

Одна транзакция: `claimDueBoards` берёт до 2000 досок и сдвигает им `next_run_at` на интервал,
задания `BoardFetchJob` уходят в очередь, затем коммит. Время — из `Clock`.

```sql
UPDATE api_boards.boards SET next_run_at = now() + interval_minutes * interval '1 minute'
WHERE id IN (
  SELECT id FROM api_boards.boards WHERE enabled AND next_run_at <= now()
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
| `run` | `boardId` | `BoardRun`: `status` `done`, `failed` или `skipped`; `inserted`, `updated`, `closed` | `EffectDrizzleQueryError`, `EnqueueError` |

Шаги 2–4 и постановка заданий разбора: `JobParseJob` уходит по каждой строке доски в `pending` —
новой, изменённой и той, чьё сообщение пропало. `next_run_at` доски уже сдвинут планировщиком, поэтому
удачный опрос его не трогает и обнуляет `consecutive_failures`. Сбой `BoardFetcher` — не ошибка
метода, а `status: 'failed'`: счётчик растёт, `next_run_at = now() + min(интервал ·
2^consecutive_failures, 24 ч)`. Доски нет или она выключена — `skipped`.

#### `JobPipeline` — разбор вакансии

`'@job-market/api-boards/JobPipeline'` · зависит от `Db`, `RawJobExtractor`,
`VacancyLocator`, `VacancyStore` · зовёт маршрут `queues/api-job-parse`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `run` | `JobParseJob`: `rawJobId`, `contentHash`; `deliveryCount` | `JobRun`: `done` с `vacancyId` или `skipped` | `AiError`, `TimeoutError`, `GeoError`, `EffectDrizzleQueryError` |
| `fail` | `JobParseJob`, ошибка, `deliveryCount` | — | `EffectDrizzleQueryError` |

`run` — шаги 5–7. Строки нет, она `done` с тем же хешем или хеш в сообщении устарел — `skipped`. Ошибка не ловится: её получает колбэк
`retry` маршрута, и повтор назначает очередь. `fail` зовёт колбэк, когда попытки кончились: строка
получает `failed`, `last_error` и `attempts`.

#### `BoardFetchQueue`, `JobParseQueue` — очереди

`'@job-market/api-boards/BoardFetchQueue'`, `'@job-market/api-boards/JobParseQueue'` · без слоя в
пакете, реализация — `QueuesLive` в `apps/web`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `enqueue` | задания: тело, ключ идемпотентности, пауза | — | `EnqueueError` |

Тела сообщений — `BoardFetchJob` (`boardId`) и `JobParseJob` (`rawJobId`); их схемы
`Schema` экспортируются для маршрутов.

### Внутренние сервисы

#### `BoardFetcher` — опрос доски

`'@job-market/api-boards/BoardFetcher'` · зависит от `HttpClient` из `effect/http`, его слой
ставит сам

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `fetchJobs` | доска: `provider`, `url` | `BoardJob[]` | `BoardFetchError` |

Выбирает функцию провайдера по `boards.provider`. Функция разбирает `boards.url` в адрес запроса к API
(Greenhouse — токен из пути, Ashby — слаг) и приводит ответ к `BoardJob`: `externalId`,
`url`, `title`, `locations`, `content` в Markdown, `publishedAt` (первая публикация),
`expiresAt`, `closed`, готовые `workplace` и `salary`, если API их отдаёт, `raw` и
`contentHash` — хеш полей, которые получает экстрактор. Новый провайдер — новая функция и
ветка выбора, не новый сервис.

- **Список всегда полный.** `fetchJobs` забирает весь список доски, все страницы: курсора и даты
  изменения от провайдера не нужно. Не дочитал страницу, получил ошибку или редирект (неверный
  слаг у Breezy и BambooHR даёт 302 на сайт продукта) — `BoardFetchError`, а не пустая доска.
- **`closed`** — API сам отдал вакансию закрытой: `status: closed`, `active: false`, `archived`.
- **Готовые поля идут в вакансию как есть.** `workplace` и `salary` из API код переносит в
  `vacancies`, экстрактор заполняет только пустые. Они входят в `contentHash`.

| Провайдер | Адрес доски → запрос | Особенности |
| --- | --- | --- |
| `greenhouse` | `boards.greenhouse.io/{token}` → `GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true` | `publishedAt` — `first_published`, не `updated_at`. Места — `offices[]`. `expiresAt` — `application_deadline`. |
| `ashby` | `jobs.ashbyhq.com/{слаг}` → `GET api.ashbyhq.com/posting-api/job-board/{слаг}?includeCompensation=true` | Места — основное и `secondaryLocations`, `workplace` — `workplaceType`, `salary` — `compensation`. Вакансии с `isListed: false` не берутся. Зарплата идёт в текст, только если доска её показывает (`shouldDisplayCompensationOnJobPostings`). Названия компании в ответе нет: компания вакансии — `boards.company_id`. |

Таймаут запроса — 30 с.

#### `RawJobExtractor` — поля вакансии с доски

`'@job-market/api-boards/RawJobExtractor'` · зависит от `LanguageModel` и `OccupationCatalog`, оба ставит его слой

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `extract` | `ClaimedRawJob`: строка `raw_jobs` с доской | `VacancyFields` — поля одной вакансии | `AiError`, `TimeoutError`, `EffectDrizzleQueryError` |

Промпт свой у домена досок: вход — одна вакансия в структуре провайдера, а не сырой пост.
`title`, ссылку, дату, компанию доски и готовые `workplace` и `salary` модель не ищет, их переносит код. Модель заполняет
остальное по описаниям полей из контракта вакансии; профессию выбирает из `OccupationCatalog.tree`,
выбор сверяет `OccupationCatalog.resolve`. Ответ модели проходит `normalizeSalary`.

### Запросы и сверка

Не сервисы, а обычные функции модуля `Effect.fn`: каждый запрос сам делает `yield* Db`, его `R` — `Db`. `Db` им подставляет рантайм точки входа, которая зовёт пайплайн.

| Функция | Что делает | Кто зовёт |
| --- | --- | --- |
| `claimDueBoards` | До `limit` досок с `next_run_at ≤ now`, сдвигает им `next_run_at` на интервал. | `BoardScheduler` |
| `getBoard` | Доска по id или `undefined`. | `BoardPipeline` |
| `recordBoardRun` | Строка `fetch_runs` и счётчик сбоев; при сбое — пауза в `next_run_at`. | `BoardPipeline` |
| `listBoardRawJobs` | Строки `raw_jobs` доски: `externalId`, `contentHash`, `closedAt`, `vacancyId`. | `BoardPipeline` |
| `diffBoardJobs` | Чистая функция: сохранённые строки и ответ доски → `BoardJobsDiff`. | `BoardPipeline` |
| `applyBoardJobsDiff` | Записывает `BoardJobsDiff`: у всех строк ответа обновляет `raw`, у изменённых — ещё хеш и поля и сбрасывает в `pending`. Возвращает `externalId` и `contentHash` всех строк доски в `pending`. | `BoardPipeline` |
| `loadRawJob` | Строка с доской или `undefined`. | `JobPipeline` |
| `linkRawJob` | Ставит строке `vacancy_id`, `done` и `attempts`. | `JobPipeline` |
| `markRawJobFailed` | Ставит строке `failed`, `last_error` и `attempts`. | `JobPipeline.fail` |

## `@job-market/vacancies`

Общая вакансия: контракт полей, запись, места, дубли. Ей пользуются пайплайны всех источников.

#### Контракт вакансии

Результат экстрактора любого домена — `VacancyFields`. Пакет даёт его так, чтобы промпты
доменов были независимы, а результат одинаков:

| Экспорт | Что это |
| --- | --- |
| `VacancyFields` | `Schema` полей вакансии; у каждого поля аннотация `description` — текст для промпта. |
| `Seniority`, `Workplace`, `WorkHours`, `ContractType`, `HiringParty`, `SalaryPeriod` | Справочники значений, `Schema.Literals`. |
| `PlaceWords` | Место словами текста: `raw`, страна, город, регион найма, `remote`. |
| `normalizeSalary` | Чистая функция: вилка, валюта ISO 4217 и период из ответа модели, `undefined` у бессмыслицы. |

#### `VacancyStore` — запись вакансий

`'@job-market/vacancies/VacancyStore'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `save` | `VacancyDraft`: `vacancyId` или `null`, `source`, ссылка, дата, название источника, `companyId`, поля вакансии, места | `vacancyId`, `duplicateOfId` | `EffectDrizzleQueryError` |
| `close` | `vacancyId[]` | — | `EffectDrizzleQueryError` |

`save` вставляет новую вакансию или обновляет переданную и одной транзакцией заменяет её места и
`vacancy_skills`, считает `fingerprint`, `salary_month_*_usd` по `currency_rates` и
`search_vector`. Оригинал для пометки дубля ищет по `fingerprint` среди открытых вакансий.

#### `VacancyLocator` — места вакансии

`'@job-market/vacancies/VacancyLocator'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `locate` | `PlaceWords[]` | места справочника и `isRemoteFromAnywhere` | `GeoError` |

#### `OccupationCatalog` — дерево профессий

`'@job-market/vacancies/OccupationCatalog'` · зависит от `Db`

| Метод | Принимает | Возвращает | Ошибки |
| --- | --- | --- | --- |
| `tree` | — | листья `occupations` с путём и описанием, для промпта | `EffectDrizzleQueryError` |
| `resolve` | `occupationId` модели или `null` | `occupationId` листа или `root` | `EffectDrizzleQueryError` |

## Ошибки

| Ошибка | Пакет | Когда |
| --- | --- | --- |
| `EffectDrizzleQueryError` | `drizzle-orm/effect-core` | Сбой запроса к базе; ошибка Postgres — в `cause`. |
| `EnqueueError` | `@job-market/api-boards` | Очередь не приняла задания. |
| `BoardFetchError` | `@job-market/api-boards` | Сеть, таймаут, статус не 2xx или ответ провайдера не по схеме. |
| `AiError` | `effect/ai` | Сбой модели или ответ не по схеме; причина — в `reason`. |
| `TimeoutError` | `effect` | Модель не ответила за отведённое время. |
| `GeoError` | `@job-market/vacancies` | Сбой запроса к гео-справочнику. |

Свои ошибки — `Schema.TaggedError` с исходной ошибкой в `cause`; чужие (`AiError`, `TimeoutError`, `EffectDrizzleQueryError`) идут как есть, контекст вызова в ошибку не кладётся: его знает тот, кто ошибку ловит. Сигнатуры на TypeScript — в `api/`, по файлу на пакет,
рядом с этим файлом.

## Опрос доски

```mermaid
sequenceDiagram
  autonumber
  participant R as route cron/api-boards
  participant S as BoardScheduler
  participant QF as BoardFetchQueue
  participant P as BoardPipeline
  participant F as BoardFetcher
  participant DB as Db
  participant VS as VacancyStore
  participant QP as JobParseQueue

  R->>S: tick
  rect rgba(128,128,128,0.12)
  Note over S,QF: одна транзакция
  S->>DB: claimDueBoards(limit): next_run_at += интервал
  S->>QF: enqueue(BoardFetchJob[])
  S->>DB: COMMIT
  end
  QF-->>P: run(boardId) из маршрута очереди
  P->>DB: getBoard(boardId)
  P->>F: fetchJobs(board)
  F-->>P: BoardJob[]
  P->>DB: listBoardRawJobs(boardId)
  Note over P: diffBoardJobs(stored, fetched)
  P->>DB: applyBoardJobsDiff(boardId, diff)
  P->>VS: close(closedVacancyIds)
  P->>DB: recordBoardRun(boardId, итог)
  P->>QP: enqueue(JobParseJob[] всех pending, ключ externalId:content_hash)
```

`diffBoardJobs` сверяет ответ со строками доски:

| Вакансия в ответе | Строка в `raw_jobs` | Итог |
| --- | --- | --- |
| есть | нет | новая строка `pending` |
| есть | есть, `content_hash` другой | поля, `raw` и хеш обновлены, статус `pending` |
| есть | есть, хеш тот же | обновлён только `raw`, статус прежний |
| есть, `closed` | есть, открыта | `closed_at = now`; её `vacancy_id` попадает в `VacancyStore.close` |
| есть | есть, `closed_at` заполнен | `closed_at = NULL`, дальше как по строкам выше |
| нет | есть, открыта | `closed_at = now`; её `vacancy_id` попадает в `VacancyStore.close` |

Сверка идёт только после удачного опроса: `BoardFetchError` значит, что список неполный, и не
закрывается ничего.

`applyBoardJobsDiff`, `VacancyStore.close`, `recordBoardRun` и отправка `JobParseJob` идут одной транзакцией.

## Разбор вакансии

```mermaid
sequenceDiagram
  autonumber
  participant Q as Vercel Queues
  participant R as route queues/api-job-parse
  participant P as JobPipeline
  participant X as RawJobExtractor
  participant L as VacancyLocator
  participant VS as VacancyStore
  participant DB as Db

  Q->>R: JobParseJob, deliveryCount
  R->>P: run(job, deliveryCount)
  P->>DB: loadRawJob(rawJobId)
  alt строки нет или done
    P-->>R: skipped
  else pending
    P->>X: extract(ClaimedRawJob)
    X-->>P: VacancyFields
    P->>L: locate(places)
    L-->>P: LocatedPlaces
    P->>VS: save(VacancyDraft) + link — одна транзакция
    P-->>R: done
  end
  R-->>Q: успех: сообщение удаляется
  alt ошибка
    R->>R: retry(error, deliveryCount)
    alt deliveryCount < 5
      R-->>Q: afterSeconds = min(2^(n-1)·60, 1800)
    else попытки кончились
      R->>P: fail(job, error, deliveryCount)
      P->>DB: markRawJobFailed
      R-->>Q: acknowledge
    end
  end
```

На примере новой вакансии `42`:

1. **Опрос нашёл вакансию.** `BoardPipeline` вставляет строку `42` в `pending` и в той же
   транзакции отправляет `{ rawJobId: 42, contentHash }` с ключом `externalId:content_hash`.
   Повторная отправка той же версии отбрасывается очередью, изменённая вакансия даёт новый
   хеш и новый ключ.
2. **Очередь доставляет сообщение** в маршрут `queues/api-job-parse` с `deliveryCount = 1` и
   держит его в аренде: другим обработчикам его не отдают.
3. **`JobPipeline.run` разбирает.** Строки нет, она `done` с тем же хешем или хеш в сообщении
   устарел — `skipped`. Иначе модель и гео, затем одной транзакцией `VacancyStore.save` и
   `linkRawJob`: у строки с `vacancy_id` `save` обновляет ту же вакансию, без него создаёт новую.
4. **Итог:**
   - **успех** — очередь удаляет сообщение;
   - **ошибка** (`AiError`, `TimeoutError`, `GeoError`, `EffectDrizzleQueryError`) — колбэк `retry` отвечает «повторить
     через `min(2^(n−1) · 60 с, 30 мин)`»: 60 с, 2 мин, 4 мин…;
   - **пятая неудача** — колбэк зовёт `JobPipeline.fail` и подтверждает сообщение; строка
     `failed`, её разбирают вручную;
   - **функция умерла** по таймауту или сбою — колбэк не вызывается, аренда истекает, сообщение
     приходит снова с `deliveryCount + 1`; строка всё ещё `pending`;
   - **битое сообщение** — тело не проходит `Schema`: колбэк сразу подтверждает его без
     повторов.

Редкие случаи:

- **Дубль.** Вторая копия увидит `done` с тем же хешем и выйдет. Пришли одновременно — модель вызовется дважды,
  но вакансия запишется одна: `raw_jobs.vacancy_id` уникален, `save` обновляет связанную.
- **Сообщение пропало** по TTL очереди (24 ч). Строка осталась `pending`, следующий опрос доски
  отправит её снова.
- **Вакансия изменилась на доске.** Следующий опрос видит другой хеш, `applyBoardJobsDiff` сбрасывает
  строку в `pending` и отправляет сообщение с новым ключом; разбор обновляет ту же вакансию.
- Компания вакансии — `boards.company_id`.

## Очереди и расписание

| Топик или крон | Тело | Маршрут `apps/web` | Параллельно | Повторы очереди |
| --- | --- | --- | --- | --- |
| крон `0 * * * *` | — | `GET /api/cron/api-boards` | 1 | — |
| `api-board-fetch` | `BoardFetchJob` | `POST /api/queues/api-board-fetch` | 20 | 3, через 60 с |
| `api-job-parse` | `JobParseJob` | `POST /api/queues/api-job-parse` | 5 | колбэк `retry`: до 5 доставок, пауза `min(2^(n−1) · 60 с, 30 мин)` |

`maxConcurrency` разбора подобран под лимиты модели. `maxDuration` функции разбора меньше
visibility timeout очереди, иначе сообщение вернётся, пока первый разбор ещё идёт.
