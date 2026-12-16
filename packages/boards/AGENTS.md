# `@job-market/boards`

Опрашивает доски компаний у провайдеров с открытым API, сохраняет их вакансии в `api_boards.provider_vacancies` и разбирает каждую новую строку моделью в `vacancies`. Код — сервисы (корневой `AGENTS.md`, «Зависимости и сервисы»), по папке на сервис сценария или сущность.

## Граница

| Отвечает                                                                                           | Не отвечает (кто отвечает)                                                                  |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| выбор досок по `next_run_at` и его сдвиг (`Boards`)                                                | таблицы `boards`, `provider_vacancies` и сид-доски — `@job-market/database`                 |
| опрос доски провайдера и перевод ответа в строку `provider_vacancies`, `contentHash`               | расписание запуска и доступ к нему — крон `apps/web`                                        |
| запись вакансий доски и состояние разбора строки (`ProviderVacancies`)                             | отправка сообщения в Vercel Queues и приём сообщений — `apps/web`                           |
| разбор одной строки моделью: промпт досок, перенос готовых полей, статус строки, транзакция записи | контракт полей вакансии, запись `vacancies` и места — `@job-market/vacancies` (`Vacancies`) |

Наружу видны `BoardScheduler`, `ProviderVacancyParser` и тег `ProviderVacancyQueue`. Остальные сервисы (`Boards`, `BoardFetcher`, `ProviderVacancies`, `ProviderVacancyExtractor`) внутренние: их слои ставят `layer` публичных сервисов.

## API

| Что                                                                                                                                  | Зачем / контракт                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BoardScheduler.run()` → `Effect<BoardSchedulerRun, EffectDrizzleQueryError>`                                                        | берёт до 5 досок, которым пора (`Boards.claimDue`), и для каждой зовёт `BoardFetcher.run`; итог — `boards` (опрошено), `failedBoards` (упало), `fetched` (вакансий отдали доски), `inserted` (новых строк), `queued` (отправлено в очередь) и `polls` — `BoardPoll` по каждой доске с теми же числами и `durationMs`. Сбой доски — не ошибка `run`; ошибка `claimDue` — ошибка |
| `BoardScheduler.layer`                                                                                                               | требует только `ProviderVacancyQueue`: `Db`, `FetchHttpClient` и сервисы пакета ставит сам                                                                                                                                                                                                                                                                                     |
| `ProviderVacancyParser.parse(providerVacancyId)` → `Effect<ParseReport, AiError \| GeoError \| EffectDrizzleQueryError \| SqlError>` | разбирает одну строку: `done` — вакансия записана и связана, `failed` — сбой касается только этой строки, `skipped` — строки нет или она уже не `pending`. Ошибка — общий сбой (модель недоступна, справочник, база): строка остаётся `pending`                                                                                                                                |
| `ProviderVacancyParser.layer`                                                                                                        | готов к запуску: модель `anthropic/claude-haiku-5.5` через Vercel AI Gateway, ключ `AI_GATEWAY_API_KEY` (`Config.Redacted`; без него слой не собирается), `Db`                                                                                                                                                                                                                 |
| `ProviderVacancyQueue`                                                                                                               | тег очереди разбора: `send(providerVacancyId)` → `Effect<void, UnknownError>`. Слоя в пакете нет, реализацию даёт приложение                                                                                                                                                                                                                                                   |

Ошибки drizzle и модели приходят как есть.

## Устройство

- `src/scheduler/` — `BoardScheduler`: `run` берёт доски у `Boards`, опрашивает их через `BoardFetcher` волной, пишет лог по доске и сводит итог.
- `src/board/` — `Boards`: единственный, кто пишет SQL к `boards`; `claimDue(limit)` → `Board[]` целиком (`.returning()`), поэтому фетчер доску заново не читает.
- `src/fetcher/` — `BoardFetcher.run(board)`: забирает вакансии у провайдера из реестра `PROVIDERS` (`providers.ts`, у каждого значения `boards.provider` есть функция — проверяет компилятор), пишет их `ProviderVacancies.upsert` и шлёт в `ProviderVacancyQueue` id строк, которые ещё `pending`. `greenhouse.ts`, `ashby.ts` — функции провайдеров; `provider-request.ts` — общее у провайдеров: `boardSlug`, `providerVacancySchema` (схема вакансии провайдера → строка) и `fetchProviderJson` (запрос без редиректов, только 2xx, таймаут, разбор схемой; любой сбой — `BoardFetchError`, `board-fetch-error.ts`).
- `src/provider-vacancy/` — `ProviderVacancies` (единственный, кто пишет SQL к `provider_vacancies`): `upsert`, `load`, `link`, `markFailed`; контракты в `provider-vacancy.ts`: `BoardProviderVacancy` — схема ещё не сохранённой строки без `board_id` (поля из схемы таблицы через `createSelectSchema`), `contentHashOf`, `ProviderVacancyToParse`, `ProviderVacancyAlreadyParsed`.
- `src/parser/` — `ProviderVacancyParser.parse`: `ProviderVacancies.load` → `Vacancies.loadOccupationLeaves` → `ProviderVacancyExtractor.extract` → `Vacancies.locatePlaces` → `vacancyDraftOf` (чистая функция, `vacancy-draft.ts`) → одна `Db.transaction` вокруг `Vacancies.save` и `ProviderVacancies.link`. `ProviderVacancyExtractor` зовёт модель (промпт — `provider-vacancy-prompt.ts`), тег `ProviderVacancyQueue` — `provider-vacancy-queue.ts`.
- **Схема провайдера переводит ответ сразу в `BoardProviderVacancy`:** у Greenhouse объект вакансии → строка, у Ashby → строка или `undefined` для вакансии, которую не берём. Перевод только в одну сторону: кодирование запрещено. Схема берёт объект как есть, чтобы в `raw` попал весь ответ.

## Правила

### Опрос

- **Список всегда полный.** Любой сбой опроса — `BoardFetchError`, а не пустой список: сеть, таймаут 30 с на запрос вместе с чтением тела, статус не 2xx, редирект, ответ не по схеме, адрес доски без токена или слага. Редирект не следуется (`redirect: 'manual'`): неверный токен у провайдера может увести на сайт продукта, и пустая страница сошла бы за пустую доску.
- **`contentHash` — SHA-256 от JSON-массива полей в этом порядке:** `url`, `title`, `locations`, `content`, `publishedAt` (ISO), `expiresAt` (ISO или `null`), `workplace`, зарплата (`[salaryMin, salaryMax, salaryCurrency, salaryPeriod]` или `null`, если все четыре `null`). `externalId` — ключ строки, `raw` меняется без смены вакансии, поэтому в хеш они не входят.
- **Upsert по `(board_id, external_id)` обновляет только поля `BoardProviderVacancy`: поля вакансии, `raw` и `content_hash`.** `status`, `attempts`, `vacancy_id`, `closed_at`, `last_error`, `processed_at` не трогает: их ведёт разбор.
- **Опрашиваются только доски, которым пора.** `Boards.claimDue` одним `UPDATE … WHERE id = any(array(SELECT … LIMIT … FOR UPDATE SKIP LOCKED))` берёт включённые доски с `next_run_at <= now`, по возрастанию `next_run_at`, и ставит им `next_run_at = now + interval_minutes`. `now` берётся из `Clock` и идёт в запрос параметром, а не `now()` Postgres: так расписание проверяется `TestClock`. Взятые строки заблокированы до конца запроса, поэтому параллельный запуск их пропускает. Подзапрос обёрнут в `array(…)`, а не `IN (…)`: `IN` с `LIMIT` Postgres может выполнить повторно и взять больше лимита.
- **За запуск — не больше 5 досок, по 5 одновременно** (`BOARDS_PER_RUN`, `POLL_CONCURRENCY`). Разбора в кроне нет, поэтому запуск — одна волна опросов около 30 с плюс запись и отправка в очередь, далеко внутри `maxDuration` роута (300 с).
- **Сбой одной доски не прерывает опрос.** `BoardFetchError`, ошибка записи или отправки в очередь — запись лога `API board poll failed` с `Cause` и полями `boardId`, `provider`, `url`; остальные доски опрашиваются, итог считает упавшую в `failedBoards`. `next_run_at` сдвинут до опроса, поэтому упавшая доска ждёт следующего `next_run_at`.
- **Каждая опрошенная доска — одна запись лога `API board polled`** с полями `BoardPoll` (`boardId`, `provider`, `url`, `fetched`, `inserted`, `queued`, `durationMs`): по ним строится мониторинг досок.
- **`inserted` — строки, которых в `provider_vacancies` не было:** upsert возвращает `xmax = 0`, у вставленной строки он ноль, у обновлённой — нет.
- **В очередь идут все строки опрошенной доски, которые после upsert ещё `pending`, а не только новые.** Так строка, записанная, но не отправленная (сбой отправки, падение функции), и строки, которые лежали `pending` до перехода на очередь, уходят в разбор при следующем опросе своей доски. Ключ идемпотентности сообщения — id строки (`apps/web`), поэтому повтор в течение суток очередь не дублирует, а повтор разбора безопасен (раздел «Разбор»).

### Разбор

- **Одно сообщение — одна строка.** `parse` получает только id и читает строку сам (`ProviderVacancies.load`): в очереди нет копии данных, которая могла устареть. Строки нет или она не `pending` — `skipped` без вызова модели.
- **Модель не заполняет то, что известно коду.** Схема ответа — `VacancyFields` без `title` и `company`: название — `provider_vacancies.title`, компания — `companies.name` компании доски, ссылка, дата, `expires_at`, название доски и `company_id` — из строки и доски. Места (`places`) модель заполняет сама из `<locations>` и текста: регион найма — в `region`, работа из любой страны — `region` «Worldwide». Готовые `workplace` и зарплату строки код ставит поверх ответа модели.
- **Профессию модель выбирает из листьев дерева в системном промпте** (`Vacancies.loadOccupationLeaves`, строка листа — `id — путь: описание`). Ответ — `occupationId` листа или `null` и `suggestedOccupation` словами; сверку с деревом делает `Vacancies.save`.
- **Зарплата: сначала провайдер, потом текст.** Есть хотя бы одна граница в строке — вилка переносится как есть, `salary_source = 'provider'`. Иначе вилка модели проходит `normalizeSalary`: осмысленная — `'text'`, бессмыслица или её нет — зарплата и `salary_source` `NULL`.
- **Вакансия и связь строки пишутся одной транзакцией, связь — только у строки `pending` без `vacancy_id`.** Транзакцию открывает `ProviderVacancyParser`, а не сервисы таблиц: только он знает, что `Vacancies.save` и `ProviderVacancies.link` идут вместе. Транзакция `@effect/sql` привязана к файберу, поэтому запросы сервисов, взятых в `make`, идут в неё. `link` ставит `vacancy_id`, `done`, `processed_at` и `attempts + 1` условным `UPDATE`; ни одной строки не обновилось — `ProviderVacancyAlreadyParsed`, транзакция откатывается, итог `skipped`. Так повторное или параллельное сообщение не создаёт вторую вакансию.
- **Таймаут 60 с или ответ модели не по схеме (`StructuredOutputError`, `InvalidOutputError`, `ContentPolicyError`) — строка `failed`.** Какие сбои касаются только одной строки, решает чистое правило `failsOnlyThisProviderVacancy`. Парсер пишет лог `Provider vacancy parse failed` с `providerVacancyId`, `ProviderVacancies.markFailed` ставит `failed`, `last_error`, `processed_at` и `attempts + 1`, только если строка ещё `pending`. Повторов нет: строка `failed` остаётся такой, upsert опроса её статус не трогает.
- **Недоступность модели (ключ, квота, сеть), сбой справочника (`GeoError`) и ошибка базы — ошибка `parse`.** Строка остаётся `pending`; приложение отвечает очереди 500, и очередь доставит сообщение снова.

### Greenhouse

- **Адрес доски — `boards.greenhouse.io/{token}` или `job-boards.greenhouse.io/{token}`,** запрос — `GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`. Путь из нескольких частей или другой хост — `BoardFetchError`.
- **`publishedAt` — `first_published`, не `updated_at`:** `updated_at` меняется от правок в Greenhouse, а нужна дата публикации. `expiresAt` — `application_deadline`.
- **Места — `name` у `offices[]`:** `location` офиса часто `null`, а `name` есть всегда.
- **`content` раскодируется из HTML-сущностей, затем переводится в Markdown** (`entities`, `turndown`): Greenhouse отдаёт HTML экранированным (`&lt;p&gt;`).
- **`workplace` и поля зарплаты — `null`:** формат места работы и зарплаты у Greenhouse не общий, а в своих полях каждой компании. Список Greenhouse отдаёт только открытые вакансии, поэтому признака закрытой вакансии у него нет.

### Ashby

- **Адрес доски — `jobs.ashbyhq.com/{слаг}`,** запрос — `GET api.ashbyhq.com/posting-api/job-board/{слаг}?includeCompensation=true`. Путь из нескольких частей или другой хост — `BoardFetchError`.
- **Вакансии с `isListed: false` не берутся:** их нет на странице доски.
- **`externalId` — `id`, `url` — `jobUrl`, места — `location` и `location` у `secondaryLocations[]`, `expiresAt` — `null`:** срока у вакансии Ashby нет.
- **`publishedAt` — `publishedAt` Ashby как есть.** По документации Ashby это дата последней публикации: повторная публикация сдвигает дату, хотя `provider_vacancies.published_at` задуман как первая публикация. Даты первой публикации Ashby не отдаёт.
- **`content` — Markdown из `descriptionHtml` без раскодирования сущностей:** Ashby отдаёт обычный HTML, и `decodeHTML` превратил бы текст `&lt;2` в начало тега.
- **`workplace` — `workplaceType`:** `OnSite` → `onsite`, `Remote` → `remote`, `Hybrid` → `hybrid`, `null` → `null`. Другое значение — ответ не по схеме.
- **Зарплата — единственный компонент `Salary` в `compensation.summaryComponents`, и только если доска её показывает (`shouldDisplayCompensationOnJobPostings`).** `interval` `1 HOUR`, `1 DAY`, `1 WEEK`, `1 MONTH`, `1 YEAR` → `salary_period`. Нет компонента, их несколько (уровни, валюты: вилку наугад не выбираем) или `interval` другой — поля зарплаты `null`, а не ошибка: в документации Ashby значения `compensationType` и `interval` перечислены не полностью. Границы и валюта переносятся как есть, отсутствующие — `null`.

## Ограничения

- **Нет сверки.** Вакансии, пропавшие с доски, остаются в `provider_vacancies` открытыми: `closed_at` никто не ставит.
- **Опрос без очереди и учёта сбоев.** `BoardScheduler` сам берёт доски по `next_run_at` в кроне; `consecutive_failures`, `last_error` досок не пишутся, паузы после сбоев нет. `next_run_at` сдвигается до опроса, поэтому не успевшие опроситься доски ждут полный интервал.
- **Нет переразбора.** Изменённая на доске вакансия и строка `failed` заново не разбираются.
- **Строка `pending` уходит в очередь заново только при опросе её доски** (раз в `interval_minutes`): выключенная доска свои `pending`-строки не дошлёт.
- **Разбор без навыков и дублей.** Промпт не просит навыков (правила записи — `packages/vacancies/AGENTS.md`).
- **Вакансии доски пишутся одним `INSERT`.** Доска больше примерно 4 тыс. вакансий упрётся в лимит параметров Postgres (65 535).

## Зависимости

- Использует: `@job-market/database` (таблицы `boards`, `provider_vacancies`, `companies`, `Db`, типы `Board`, `ProviderVacancy`, константы `BOARD_PROVIDERS`, `WORKPLACES`, `SALARY_PERIODS`), `@job-market/vacancies` (`Vacancies`, `VacancyFields`, `normalizeSalary`); внешние: `effect` (`HttpClient`, `Schema`, `effect/ai`), `@effect/ai-anthropic` (клиент и модель через AI Gateway), `drizzle-orm` (запросы), `entities` (HTML-сущности Greenhouse), `turndown` (HTML в Markdown).
- Используют: `apps/web` (крон `GET /api/cron/api-boards` — `BoardScheduler`, потребитель очереди `POST /api/queues/parse-provider-vacancy` — `ProviderVacancyParser`, реализация `ProviderVacancyQueue`).

## Команды

| Команда                                 | Что делает                                                                                                                                                                                                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @job-market/boards test` | разбор снятых ответов Greenhouse и Ashby, выбор досок по `next_run_at`, upsert и строки для очереди, опрос доски с подменённой записью и очередью, планировщик с подменённым фетчером, перенос полей в вакансию, экстрактор с подменённой моделью и разбор строки на тестовой базе |

Тесты на базе — да. Файлы тестов идут по одному (`--test-concurrency=1`). Тесты расписания ставят `TestClock` на 2000-01-01, поэтому сид-доски тестовой базы им не пора; тесты заводят свои доски с `next_run_at` раньше этого времени (`src/schedule.test-utils.ts`). Каждый тест на базе — один эффект внутри `runInRolledBackTransaction` из `src/db.test-utils.ts`; сервисы под тестом собираются из `layerWithoutDependencies` и берут `Db` теста. Доски, строки и вакансии заводит `src/provider-vacancy.test-utils.ts`. `fixtures/greenhouse-airbnb-jobs.json` и `fixtures/ashby-ramp-jobs.json` — снятые ответы досок Airbnb и Ramp, урезанные до трёх вакансий.
