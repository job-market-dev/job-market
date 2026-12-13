# `@job-market/api-boards`

Забирает все открытые вакансии с досок компаний у провайдеров с открытым API, сохраняет их в `api_boards.raw_jobs` и разбирает моделью в `vacancies`.

## Граница

| Отвечает                                                                            | Не отвечает (кто отвечает)                                             |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| опрос доски провайдера и перевод ответа в строку `raw_jobs`, `contentHash`          | таблицы `boards`, `raw_jobs` и сид-доски — `@job-market/database`      |
| запись вакансий доски в `raw_jobs`                                                  | расписание запуска и доступ к нему — крон `apps/web`                   |
| выбор досок для опроса: все включённые                                              | пул базы и `DATABASE_URL` — `Db.layer`, его ставит рантайм крона       |
| разбор строк `raw_jobs` моделью: промпт досок, перенос готовых полей, статус строки | контракт полей вакансии и запись `vacancies` — `@job-market/vacancies` |

Наружу видны `runBoardPipeline` и `runRawJobParsing` с итогами, `BoardFetchError` и сервисы `BoardFetcher` и `RawJobExtractor` — их слои ставит рантайм точки входа. Запросы к базе (`listEnabledBoards`, `upsertBoardRawJobs`, `listPendingRawJobs`, `linkRawJob`, `markRawJobFailed`) — внутренние.

## API

| Что                                                                                                                      | Зачем / контракт                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runBoardPipeline()` → `Effect<BoardPipelineRun, BoardFetchError \| EffectDrizzleQueryError, BoardFetcher \| Db>`        | по очереди опрашивает включённые доски и пишет их вакансии в `raw_jobs`; итог — `boards` (сколько досок опрошено), `fetched` (сколько вакансий отдали доски), `inserted` (сколько из них новых для `raw_jobs`) и `polls` — `BoardPoll` по каждой доске с теми же числами и `durationMs` |
| `BoardFetchError`                                                                                                        | доску не удалось прочитать целиком: `provider`, `url` и исходная ошибка в `cause`                                                                                                                                                                                                       |
| `BoardFetcher.layer`                                                                                                     | готов к запуску: HTTP-клиент (`FetchHttpClient`) ставит сам                                                                                                                                                                                                                             |
| `runRawJobParsing()` → `Effect<RawJobParsingRun, AiError \| EffectDrizzleQueryError \| SqlError, RawJobExtractor \| Db>` | разбирает до 20 самых старых строк `pending`; итог — сколько строк `done`, `failed` и `skipped` (строку уже разобрал другой запуск). Таймаут и ответ модели не по схеме — не ошибка функции, а `failed` у строки; недоступность модели и ошибка базы прерывают разбор                   |
| `RawJobExtractor.layer`                                                                                                  | готов к запуску: модель `anthropic/claude-haiku-5.5` через Vercel AI Gateway, ключ — `AI_GATEWAY_API_KEY` (`Config.Redacted`); без переменной слой не собирается (`ConfigError`)                                                                                                        |
| `RawJobExtractor.layerWithoutDependencies`                                                                               | требует `LanguageModel` из `effect/ai`: для теста с подменённой моделью                                                                                                                                                                                                                 |

Ошибка запроса drizzle приходит как есть.

## Устройство

- `src/board-fetcher.ts` — `BoardFetcher.fetchJobs(board)` выбирает функцию провайдера по `boards.provider` из `PROVIDER_FETCHERS`: у каждого провайдера `BOARD_PROVIDERS` она есть, это проверяет компилятор. `src/greenhouse.ts` — функция Greenhouse `fetchGreenhouseJobs`, `src/ashby.ts` — функция Ashby `fetchAshbyJobs`; обе сами берут `HttpClient`, `BoardFetcher` берёт его в `make` и подставляет в `fetchJobs`.
- `src/provider-request.ts` — общее у провайдеров: `boardSlug` (токен или слаг — единственная часть пути на известном хосте), `providerRawJob` (схема вакансии провайдера → строка) и `fetchProviderJson` (запрос без редиректов, только 2xx, таймаут, разбор ответа схемой; любой сбой — `BoardFetchError`).
- `src/board-pipeline.ts` — `runBoardPipeline`: функция, а не сервис; берёт `BoardFetcher` и зовёт запросы `listEnabledBoards` и `upsertBoardRawJobs` из того же файла, которые сами делают `yield* Db`. Сервис здесь только `BoardFetcher`: он ходит в сеть, и тест подменяет его подделкой.
- `src/board-job.ts` — `BoardRawJob`, `contentHashOf` и `BoardFetchError`. `BoardRawJob` — схема ещё не сохранённой строки `raw_jobs` без `board_id`: поля берутся из схемы таблицы (`createSelectSchema` из `drizzle-orm/effect-schema`), поэтому отдельного типа вакансии доски нет, а `upsertBoardRawJobs` пишет её как есть, добавив `boardId`.
- `src/raw-job-parsing.ts` — `runRawJobParsing`: берёт строки `listPendingRawJobs` (`src/raw-job.ts`), зовёт `RawJobExtractor.extract`, собирает `VacancyDraft` чистой функцией `vacancyDraftOf` (`src/vacancy-draft.ts`) и пишет одной транзакцией `saveVacancy` из `@job-market/vacancies` и `linkRawJob`. Сервис здесь только `RawJobExtractor` (`src/raw-job-extractor.ts`): он зовёт модель, и тест подменяет его подделкой. Промпт и текст вакансии для модели — `src/raw-job-prompt.ts`.
- **Схема провайдера переводит ответ сразу в `BoardRawJob`:** схему собирает `providerRawJob` из схемы вакансии провайдера и функции перевода: у Greenhouse объект вакансии из ответа → `BoardRawJob`, у Ashby → `BoardRawJob` или `undefined` для вакансии, которую не берём. Перевод только в одну сторону: строку обратно в ответ провайдера не собрать, кодирование запрещено. Схема берёт на вход объект как есть, а не разобранный, чтобы в `raw` попал весь ответ, включая поля, которые мы не читаем.

## Правила

- **Список всегда полный.** Любой сбой опроса — `BoardFetchError`, а не пустой список: сеть, таймаут 30 с на запрос вместе с чтением тела, статус не 2xx, редирект, ответ не по схеме, адрес доски без токена или слага. Редирект не следуется (`redirect: 'manual'`): неверный токен у провайдера может увести на сайт продукта, и пустая страница сошла бы за пустую доску.
- **`contentHash` — SHA-256 от JSON-массива полей в этом порядке:** `url`, `title`, `locations`, `content`, `publishedAt` (ISO), `expiresAt` (ISO или `null`), `workplace`, зарплата (`[salaryMin, salaryMax, salaryCurrency, salaryPeriod]` или `null`, если все четыре `null`). Это поля, которые получит экстрактор. `externalId` — ключ строки, `raw` меняется без смены вакансии, поэтому в хеш они не входят. Сверка доски должна считать хеш той же формулой (`contentHashOf`), иначе все строки сочтутся изменёнными.
- **Upsert по `(board_id, external_id)` обновляет только поля `BoardRawJob`: поля вакансии, `raw` и `content_hash`.** `status`, `attempts`, `vacancy_id`, `closed_at`, `last_error`, `processed_at` не трогает: их ведут разбор вакансии и сверка.
- **Доски опрашиваются по очереди, сбой одной прерывает весь опрос.** Следующие доски в этом запуске не опрашиваются, уже записанные вакансии остаются.
- **Каждая опрошенная доска — одна запись лога `API board polled`** с полями `BoardPoll` (`boardId`, `provider`, `url`, `fetched`, `inserted`, `durationMs`): по ним строится мониторинг досок, и запись появляется, даже если следующая доска сорвёт запуск.
- **`inserted` — строки, которых в `raw_jobs` не было:** upsert возвращает `xmax = 0`, у вставленной строки он ноль, у обновлённой — нет. Обновлённые не считаются отдельно: upsert обновляет каждую уже известную строку, поэтому их число — `fetched − inserted`.

### Разбор

- **Разбор идёт в кроне после опроса, по 20 строк за запуск и по 5 одновременно** (`RAW_JOBS_PER_RUN`, `PARSE_CONCURRENCY`). Вызов модели ограничен 60 с (`Effect.timeout`), поэтому худший запуск — четыре волны по 60 с, и он вместе с опросом укладывается в `maxDuration` роута (300 с). Строки берутся по `created_at`, старые первыми: новые вакансии не отодвигают давно ждущие.
- **Берутся строки `pending` без `vacancy_id`.** Строка с `vacancy_id` уже разобрана.
- **Модель не заполняет то, что известно коду.** Схема ответа — `VacancyFields` без `title` и `company`: название берётся из `raw_jobs.title`, компания — `companies.name` компании доски, ссылка, дата, `expires_at`, название доски, `company_id` и места — из строки и доски. Готовые `workplace` и зарплату из `raw_jobs` код ставит поверх ответа модели.
- **Зарплата: сначала провайдер, потом текст.** Есть хотя бы одна граница в `raw_jobs` — вилка переносится как есть, `salary_source = 'provider'`. Иначе вилка модели проходит `normalizeSalary`: осмысленная — `salary_source = 'text'`, бессмыслица или её нет — зарплата и `salary_source` `NULL`.
- **Вакансия и связь строки пишутся одной транзакцией, связь — только у строки `pending` без `vacancy_id`.** `linkRawJob` ставит `vacancy_id`, `done`, `processed_at` и `attempts + 1` условным `UPDATE`; ни одной строки не обновилось — `RawJobAlreadyParsed`, транзакция откатывается, строка считается `skipped`. Так повторный или параллельный запуск крона не создаёт вторую вакансию: уникальный `vacancy_id` не поймал бы вакансию без ссылки.
- **Таймаут или ответ модели не по схеме (`StructuredOutputError`, `InvalidOutputError`, `ContentPolicyError`) — строка `failed`, остальные разбираются дальше.** Какие сбои касаются только одной строки, решает чистое правило `failsOnlyThisRawJob`. `markRawJobFailed` ставит `failed`, `last_error` (сообщение исходной ошибки), `processed_at` и `attempts + 1`, только если строка ещё `pending`; ошибка пишется в лог `API raw job parse failed` с `rawJobId`. Повторов нет: строка `failed` остаётся такой, upsert опроса её статус не трогает.
- **Недоступность модели (ключ, квота, сеть) и ошибка базы прерывают разбор.** Это не сбой одной вакансии: со следующей строкой было бы то же самое. Незаконченные строки остаются `pending` и берутся следующим запуском.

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
- **`publishedAt` — `publishedAt` Ashby как есть.** По документации Ashby это дата последней публикации: повторная публикация сдвигает дату, хотя `raw_jobs.published_at` задуман как первая публикация. Даты первой публикации Ashby не отдаёт.
- **`content` — Markdown из `descriptionHtml` без раскодирования сущностей:** Ashby отдаёт обычный HTML, и `decodeHTML` превратил бы текст `&lt;2` в начало тега.
- **`workplace` — `workplaceType`:** `OnSite` → `onsite`, `Remote` → `remote`, `Hybrid` → `hybrid`, `null` → `null`. Другое значение — ответ не по схеме.
- **Зарплата — единственный компонент `Salary` в `compensation.summaryComponents`, и только если доска её показывает (`shouldDisplayCompensationOnJobPostings`).** `interval` `1 HOUR`, `1 DAY`, `1 WEEK`, `1 MONTH`, `1 YEAR` → `salary_period`. Нет компонента, их несколько (уровни, валюты: вилку наугад не выбираем) или `interval` другой — поля зарплаты `null`, а не ошибка: в документации Ashby значения `compensationType` и `interval` перечислены не полностью. Границы и валюта переносятся как есть, отсутствующие — `null`.

## Ограничения

`runBoardPipeline` — минимальная версия опроса из `docs/architecture/api-boards-services/README.md`:

- **Нет сверки.** Вакансии, пропавшие с доски, остаются в `raw_jobs` открытыми: `closed_at` никто не ставит.
- **Нет расписания доски и учёта сбоев.** `runBoardPipeline` не принимает `boardId` от планировщика и сам берёт включённые доски; `fetch_runs`, `consecutive_failures` и `next_run_at` не пишутся. Сбой опроса — ошибка функции.
- **Разбор без очередей.** `runRawJobParsing` зовёт крон после опроса, а не `JobPipeline` из очереди `JobParseQueue`: повторов разбора и переразбора изменённых и `failed` строк нет, изменённая на доске вакансия остаётся со старой версией в `vacancies`.
- **Разбор без профессий, мест, навыков и дублей.** Промпт не получает дерева профессий и не просит мест и навыков: `occupation_id = 'root'`, `locations` — копия `raw_jobs.locations` (правила записи — `packages/vacancies/AGENTS.md`).
- **Вакансии доски пишутся одним `INSERT`.** Доска больше примерно 4 тыс. вакансий упрётся в лимит параметров Postgres (65 535).

## Зависимости

- Использует: `@job-market/database` (таблицы `boards`, `raw_jobs`, `companies`, `Db`, константы `BOARD_PROVIDERS`, `WORKPLACES`, `SALARY_PERIODS`), `@job-market/vacancies` (`VacancyFields`, `normalizeSalary`, `saveVacancy`); внешние: `effect` (`HttpClient`, `Schema`, `effect/ai`), `@effect/ai-anthropic` (клиент и модель Anthropic через AI Gateway), `drizzle-orm` (запросы), `entities` (HTML-сущности Greenhouse), `turndown` (HTML в Markdown).
- Используют: `apps/web` (роут `GET /api/cron/api-boards`: опрос и разбор).

## Команды

| Команда                                     | Что делает                                                                                                                                                |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @job-market/api-boards test` | разбор снятых ответов Greenhouse и Ashby, запись в `raw_jobs`, перенос полей в вакансию, экстрактор с подменённой моделью и разбор строк на тестовой базе |

Тесты на базе — да. Файлы тестов идут по одному (`--test-concurrency=1`): разбор берёт все строки `pending` базы и забрал бы строки, которые в это время пишет тест опроса. В тестовой базе уже есть сид-доски Airbnb и Ramp: подменённый `BoardFetcher` отдаёт для них пустой список, тесты заводят свои доски и удаляют их после прогона. `fixtures/greenhouse-airbnb-jobs.json` — снятый ответ доски Airbnb, урезанный до трёх вакансий. `fixtures/ashby-ramp-jobs.json` — снятый ответ доски Ramp, урезанный до трёх вакансий; скрытой вакансии в нём нет, а скрытая зарплата без компонентов, поэтому эти случаи тест собирает из вакансии снимка, меняя поля.
