# `@job-market/web`

Показывает гео-справочник и собранные вакансии, запускает по крону опрос досок API и загрузку курсов валют, принимает из Vercel Queues вакансии на разбор моделью, будит агента доски задач и применяет миграции базы.

## Граница

| Отвечает                                                                                                               | Не отвечает (кто отвечает)                                                  |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| рантаймы Effect точек входа и запуск эффектов из серверного кода                                                       | слой `Db` — `@job-market/database`                                          |
| запросы, которые нужны только страницам (`src/app/**`)                                                                 | таблицы и миграции — `@job-market/database`                                 |
| кроны досок API и агента доски: расписание, доступ по `CRON_SECRET`; `maxDuration` крона досок                         | опрос досок, запись `provider_vacancies` и их разбор — `@job-market/boards` |
| очередь разбора: реализация `ProviderVacancyQueue` (`send` из `@vercel/queue`), потребитель и подписка в `vercel.json` | что делать с сообщением — `ProviderVacancyParser` из `@job-market/boards`   |
| крон курсов валют: расписание, доступ по `CRON_SECRET`                                                                 | загрузка курсов и запись `currency_rates` — `@job-market/vacancies`         |
| гео-админка (`src/app/geo`): чтение справочника для экрана                                                             | данные справочника и правила разбора мест — `@job-market/geo`               |
| страница вакансий (`src/app/vacancies`): чтение `provider_vacancies`                                                   | сбор вакансий и `closed_at` — `@job-market/boards`                          |
| логгер Effect приложения (`src/runtime.ts`)                                                                            | логи пакетов — сами пакеты через `Effect.log*`                              |
| скрипт `db:migrate` (`scripts/`)                                                                                       | применение миграций — `@job-market/database/migrate`                        |

Правила справочника (ключ места, предки, показ, нормализация названий) приложение не копирует: берёт их из `@job-market/geo`.

## API

У приложения нет экспортов для других пакетов. Его контракт — страницы и скрипты.

| Что                                       | Зачем / контракт                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/geo`                                    | итоги справочника, поиск места (`?q=`), регионы найма, страны с фильтром `?continent=`                                                                                                                                                                                                                                                                                                                                                                           |
| `/geo/countries/[code]`                   | страна, её регионы, предки, названия и города (`?city=` — часть названия, `?page=`); не код страны — 404                                                                                                                                                                                                                                                                                                                                                         |
| `/geo/cities/[id]`                        | город, предки, названия; id не целое положительное число или города нет — 404                                                                                                                                                                                                                                                                                                                                                                                    |
| `/geo/regions/[code]`                     | регион найма, его страны, предки, покрытие, названия; код не `^[a-z][a-z_]*$` или региона нет — 404                                                                                                                                                                                                                                                                                                                                                              |
| `/vacancies`                              | открытые вакансии из `provider_vacancies` карточками, новые сверху, по 20 на страницу (`?page=`); над выдачей «Найдено N вакансий» — общее число открытых                                                                                                                                                                                                                                                                                                        |
| `GET /api/cron/api-boards`                | запускает `BoardScheduler.run` (доски, которым пора по `next_run_at`); без заголовка `Authorization: Bearer ${CRON_SECRET}` — 401. Успех — 200 и итог опроса в JSON (`boards`, `failedBoards`, `fetched`, `inserted`, `queued`, `polls`); упавшие доски — не сбой, а `failedBoards`. Сбой выбора досок — 500                                                                                                                                                     |
| `POST /api/queues/parse-provider-vacancy` | потребитель топика `parse-provider-vacancy` Vercel Queues (`handleCallback`): сообщение `{ providerVacancyId }` → `ProviderVacancyParser.parse`. `done`, `failed`, `skipped` — сообщение обработано; ошибка разбора или сообщение не по схеме — исключение, `handleCallback` отвечает 500, и очередь доставит сообщение снова через 60 с (`retryAfterSeconds`) до истечения срока хранения (24 ч). Снаружи роут не вызвать: Vercel пускает к нему только очередь |
| `GET /api/cron/currency-rates`            | запускает `refreshCurrencyRates`; без `Authorization: Bearer ${CRON_SECRET}` — 401. Успех — 200 и `{ date, currencies }` в JSON, сбой загрузки или записи — 500, прежние курсы остаются                                                                                                                                                                                                                                                                          |
| `GET /api/cron/claude-agent`              | запускает workflow «Claude agent» в GitHub (`workflow_dispatch` на `main`); без `Authorization: Bearer ${CRON_SECRET}` — 401, ответ GitHub не 2xx — 500                                                                                                                                                                                                                                                                                                          |

## Устройство

- **`src/runtime.ts`** — `runtimeFor(layer)` собирает `ManagedRuntime` из слоя точки входа и слоя логгера через общий на процесс `MemoMap`: рантаймы, собранные в одну функцию Vercel, делят один пул `Db.layer`. `runEffect(runtime, effect, log)` → `Promise<Error | A>`: успех — значение, сбой — `Error` (причина из `Cause`). Это единственное место, где эффект запускается и разбирается `Exit` (корневой `AGENTS.md`, раздел «Effect», «Запуск»).
- **Рантайм у каждой точки входа свой** (корневой `AGENTS.md`, раздел «Effect», «Запуск»): гео-админка — `src/app/geo/geo-runtime.ts` (`Db.layer`, запуск через `runGeoQuery`), страница вакансий — константа в `src/app/vacancies/page.tsx` (`Db.layer`), крон досок — константа в своём роуте (`BoardScheduler.layer` с `providerVacancyQueueLayer`), потребитель очереди — константа в своём роуте (`ProviderVacancyParser.layer`), крон курсов — константа в своём роуте (`CurrencyRateFetcher.layer` и `Db.layer`), крон агента — константа в своём роуте (`FetchHttpClient.layer`). Рантайм — константа модуля; слои собираются при первом запуске эффекта.
- **Итог и сбой запуска пишет `runEffect`** по `log` точки входа (`RunLog`: `module`, `name`, `annotations`, `summary`). Все записи эффекта идут с `module` и `annotations`. Сбой — `Effect.logError('<name> failed', cause)` с `status: 'failed'` и `durationMs`. Успех пишется, только если задан `summary`: `'<name> finished'` с `status: 'ok'`, `durationMs` и полями `summary(значение)`. Страницам лог успеха не нужен, поэтому `summary` задаёт только крон.
- **Логгер — стандартный логгер Effect.** При `NODE_ENV=production` — `Logger.consoleJson`: одна JSON-строка на запись, её разбирают логи Vercel. В остальных окружениях — `Logger.consolePretty()` для чтения глазами. Минимальный уровень `References.MinimumLogLevel` — из `LOG_LEVEL`, по умолчанию `Info`. Обе переменные читаются через `Config`.
- Запросы страниц — `Effect.fn` с `yield* Db` рядом со страницей (`src/app/geo/geo-data.ts`, `src/app/geo/place-data.ts`, `src/app/vacancies/vacancies-data.ts`); независимые запросы идут через `Effect.all(..., { concurrency: 'unbounded' })`. Поиск места в админке — `searchPlaces` из `@job-market/geo/server` через `runGeoQuery`.
- **Переключатель страниц** `src/app/page-links.tsx` общий для разделов: им пользуются города страны и вакансии.
- **Крон** (`src/app/api/cron/api-boards/route.ts`) — `crons` в `vercel.json`, `*/15 * * * *`. Vercel Cron присылает `GET` с `Authorization: Bearer ${CRON_SECRET}`. Роут отдаёт в `runEffect` только `BoardScheduler.run` с `module: 'cron-api-boards'`, `name: 'API boards run'` и `summary`: успех — `API boards run finished` с `status: 'ok'`, `boards`, `failedBoards`, `fetched`, `inserted`, `queued`, `durationMs`; сбой выбора досок — `API boards run failed` с `Cause`, `status: 'failed'` и `durationMs`, и ответ 500. Разбора в кроне нет. Каждая доска опрашивается раз в свой `interval_minutes`, а не каждые 15 минут.
- **Очередь разбора.** `src/provider-vacancy-queue.ts` — `providerVacancyQueueLayer`, реализация тега `ProviderVacancyQueue`: `send('parse-provider-vacancy', { providerVacancyId }, { idempotencyKey: providerVacancyId })` из `@vercel/queue`. Ключ идемпотентности — id строки: фетчер шлёт все `pending`-строки доски при каждом опросе, и очередь не дублирует сообщение, отправленное за последние 24 ч. Авторизация — OIDC Vercel, переменных не нужно. Сообщение привязано к деплою, который его отправил.
- **Потребитель очереди** (`src/app/api/queues/parse-provider-vacancy/route.ts`) — `functions` в `vercel.json`: `experimentalTriggers` с `queue/v2beta`, топиком `parse-provider-vacancy` и `retryAfterSeconds: 60`. `handleCallback` зовёт `runEffect` с `parseMessage`: разбор сообщения `Schema`, затем `ProviderVacancyParser.parse`; `module: 'queue-parse-provider-vacancy'`, `name: 'Provider vacancy parse'`, аннотации `messageId` и `deliveryCount`, `summary` — `outcome`. Ошибка — исключение: сообщение не подтверждается и приходит снова. `maxDuration` — 300 с; сколько сообщений разбирается одновременно, решает очередь.
- **Крон курсов** (`src/app/api/cron/currency-rates/route.ts`) — `crons` в `vercel.json`, `30 3 * * *` (раз в сутки). Роут отдаёт в `runEffect` `refreshCurrencyRates` с `module: 'cron-currency-rates'`, `name: 'Currency rates run'` и `summary`: успех — `Currency rates run finished` с `status: 'ok'`, `date`, `currencies`, `durationMs`; сбой — `Currency rates run failed` с `Cause`, `status: 'failed'` и `durationMs`.
- **Крон агента** (`src/app/api/cron/claude-agent/route.ts`) — `crons` в `vercel.json`, `7,22,37,52 * * * *` (круглосуточно каждые 15 минут). Шлёт `POST` в GitHub `actions/workflows/claude-agent.yml/dispatches` с токеном `GITHUB_DISPATCH_TOKEN`: расписание GitHub Actions срабатывает редко и непредсказуемо, а крон Vercel — надёжно. Задачи с доски выбирает сам workflow (`docs/agents-workflow/README.md`). Проверка `CRON_SECRET` у всех кронов — `src/app/api/cron/cron-secret.ts`.
- **Скрипты** запускаются `node` без сборки. `migrate.ts` зовёт `migrateDatabase` из `@job-market/database/migrate`.

### Переменные окружения

Образец — `.env.example`; локально — `.env.local`, тестовая база для `db:migrate:test` — `.env.test`.

| Переменная              | Кто читает                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | `Db.layer` в рантаймах гео-админки, вакансий и кронов                                                           |
| `DATABASE_URL_UNPOOLED` | `db:migrate`, если задана; `DATABASE_URL` нужен и при ней                                                       |
| `NODE_ENV`              | логгер в рантаймах: `production` — JSON, иначе pretty                                                           |
| `LOG_LEVEL`             | логгер в рантаймах: минимальный уровень, по умолчанию `Info`                                                    |
| `CRON_SECRET`           | `GET /api/cron/*`: доски, курсы и агент; задаётся в проекте Vercel                                              |
| `GITHUB_DISPATCH_TOKEN` | `GET /api/cron/claude-agent`: fine-grained токен с Actions: write на репозиторий; в Vercel                      |
| `AI_GATEWAY_API_KEY`    | `ProviderVacancyParser.layer` в рантайме потребителя очереди: ключ Vercel AI Gateway; задаётся в проекте Vercel |

## Правила

Интерфейс — [Mantine](https://mantine.dev), тема `src/theme.ts`, провайдер в `src/app/layout.tsx`:

- **Минимально меняй дефолтное поведение и вид компонентов Mantine.** Сначала ищи готовый компонент и его штатные пропсы; кастомизация — только когда без неё задачу не решить.
- **Кастомизируй через пропсы, завязанные на дизайн-систему:** `gap`, `size`, `p`/`px`/`py`, `m`/`mx`/`my`, `radius`, `c`, `bg`, `fw`, `fz`, `variant`, `color` и т. п. — со значениями-токенами темы (`xs`, `sm`, `md`, `lg`, `xl`, цвета палитры), а не с произвольными числами и пикселями.
- **Раскладку собирай из layout-компонентов** (`Stack`, `Group`, `Flex`, `SimpleGrid`, `Grid`, `Container`, `Box`) вместо самописных обёрток с CSS.
- **Если пропсов не хватает**, по порядку предпочтения: `classNames`/`styles` у компонента → CSS Modules с переменными Mantine (`var(--mantine-spacing-md)`, `var(--mantine-color-blue-6)`) → изменения в `theme.ts`, если правка нужна во всём приложении. Инлайн-`style` с захардкоженными значениями и переопределение внутренних классов `.mantine-*` — не используем.
- **Новые общие токены (цвета, отступы, шрифты) — в `src/theme.ts`,** а не по месту: тема одна на всё приложение.

Гео-админка (`src/app/geo`):

- **Предки считаются по регионам из базы, а не по `REGIONS`.** Админка показывает и архивные регионы, поэтому состав берёт из `geo_region_countries` и передаёт его в `ancestors` и `covers`. Предки страны и города — только по действующим регионам (`activeMembers`): архивный регион в предках места не участвует. На странице региона к действующим добавляется сам регион, даже архивный: иначе у архивного региона не было бы ни предков, ни покрытия.
- **Регионы в таблицах — сначала действующие, внутри — от узких к широким** (по числу стран, затем по коду), как в предках места. Название региона в цепочке предков берётся из строки базы, чтобы показать и архивный; код, которого нет в базе, показывается как есть.
- **У страны считаются только действующие города**; регионы страны — все, куда она входит, включая архивные.
- **Города страны — по 100 на страницу** (`CITIES_PAGE_SIZE`), от больших к меньшим, архивные тоже, с пометкой. Фильтр `?city=` ищет часть названия в `name`, `name_ru` и `name_en` без учёта регистра; `%`, `_` и `\` в нём экранируются, поэтому ищутся буквально. Страница живёт в адресе: её можно открыть в новой вкладке.
- **Поиск места — то же автодополнение, что в приложении** (`searchPlaces`, до 50 подсказок): по началу названия, от двух символов, без архивных мест. Поле поиска пересоздаётся по запросу (`key={query}`): при переходе по истории оно показывает запрос из адреса.
- **Неверный адрес — 404, а не ошибка.** Код страны проверяет `isCountryCode`, код региона — форма `^[a-z][a-z_]*$` как в `geo_regions`, id города — целое положительное число.
- **Сбой запроса пишет в лог `runEffect`:** страница передаёт в `runGeoQuery(effect, name, annotations)` имя запроса (`'Geo city'` → запись `Geo city failed`) и аннотации `action` и параметры запроса, `runGeoQuery` добавляет `module: 'geo-admin'`. Пользователю страница показывает `LoadError`.
- **Данные GeoNames — CC BY 4.0.** Подвал `src/app/geo/layout.tsx` ссылается на GeoNames и лицензию на каждой странице админки.

Вакансии (`src/app/vacancies`):

- **Открытая вакансия — строка `provider_vacancies` с `closed_at IS NULL`;** то же условие у счётчика. `expires_at` страница не учитывает: она показывает сырые данные, как их собрал крон.
- **Порядок — `published_at DESC`, затем `id`,** по 20 строк (`VACANCIES_PAGE_SIZE`), внизу нумерованные страницы (`PageLinks`). Неверный `?page` (не целое положительное число) — первая страница. Страница за последней — сообщение и переключатель, без падения; нет ни одной вакансии — «Вакансий пока нет» без переключателя.
- **Счётчик над выдачей — «Найдено N вакансий»** (`foundVacancies` в `src/app/vacancies/vacancy-format.ts`): число с разделителем разрядов, слово согласовано с числом через `Intl.PluralRules('ru')` (1 вакансия, 2 вакансии, 5 вакансий), глагол всегда «Найдено».
- **Карточка вакансии — стандартные компоненты Mantine без своих стилей:** название, зарплата, компания, места, «3 дня назад · источник» и кнопка «Откликнуться». Пустое поле (нет мест, нет валюты или периода зарплаты) не выводится вовсе, вместе со своим разделителем. Источник — провайдер доски (`boards.provider`), имя для показа — `providerName` в `src/app/vacancies/vacancy-format.ts`.
- **Ссылка на вакансию — только для `http:` и `https:`.** `url` приходит из API доски без проверки схемы; другая схема (например, `javascript:`) оставляет название текстом и убирает кнопку «Откликнуться». Название и кнопка открывают ссылку в новой вкладке с `rel="noopener noreferrer"`.
- **Зарплата — в валюте и периоде источника:** вилка «A – B», «от A» или «до B», затем период («в час», «в день», «в неделю», «в месяц», «в год»). Совпадающие границы — одно число. Сумма выводится до двух знаков после запятой без лишних нулей, чтобы дробная почасовая ставка (18.5) не округлялась: «18,5 $», а целая — «100 000 $». Нет ни `salary_min`, ни `salary_max` — «Зарплата не указана». Валюту форматирует `Intl.NumberFormat` с `style: 'currency'`, только если код из трёх латинских букв: на другой строке он бросает `RangeError`, а `salary_currency` — свободный текст. Такой код показывается как есть после чисел.
- **Дата публикации — относительная, по дням в UTC:** «сегодня», «вчера», «N дней назад»; точная дата (день в UTC) — во всплывающей подсказке. «Сейчас» берёт эффект страницы (`DateTime.nowAsDate`), обе даты считаются на сервере при рендере: пояс сервера и браузера на показ не влияет, расхождения при гидрации нет. Дата в будущем (часы источника спешат) — «сегодня».
- **Рендер на каждый запрос, без кэша** (`dynamic = 'force-dynamic'`).
- **Сбой запроса пишет в лог `runEffect`:** `Vacancies page failed` с `Cause` и аннотациями `module: 'vacancies'`, `page`. Пользователю страница показывает сообщение об ошибке.

Крон (`src/app/api/cron`):

- **Сбой выбора досок прерывает запуск, разбор не идёт; сбой одной доски — нет.** Ошибка `claimDueBoards` — роут отвечает 500, сбой пишет `runEffect` одной записью `API boards run failed`, строки `pending` разберёт следующий запуск. Упавшая доска пишется в лог пакетом (`API board poll failed`), считается в `failedBoards` и ждёт своего следующего `next_run_at`.
- **Сбой загрузки курсов не трогает таблицу.** Ответ API разбирается целиком до записи, upsert — один запрос; роут отвечает 500, а вакансии берут последний прежний курс.
- **Без `AI_GATEWAY_API_KEY` крон не работает целиком.** Слой модели входит в рантайм крона, и без ключа рантайм не собирается: опрос тоже не запустится, `runEffect` пишет сбой сборки в лог.
- **Без `CRON_SECRET` крон отказывает всем.** Незаданная или пустая переменная — 401 на любой запрос: иначе проверка пропустила бы `Bearer undefined`. Заголовок сравнивается за постоянное время (`timingSafeEqual`), чтобы секрет нельзя было подобрать по времени ответа.

Скрипты (`scripts/`):

- **Окружение скрипта выбирает `NODE_ENV`.** Не задан или `development` — `apps/web/.env.local`, `test` — `.env.test`, `production` — только переменные окружения; другое значение, нечитаемый файл или пустой `DATABASE_URL` — сообщение и код выхода 1. `db:migrate` тоже требует `DATABASE_URL`, а подключается к `DATABASE_URL_UNPOOLED`, если она задана: миграции идут мимо пулера Neon. `DATABASE_URL` есть везде, где идут миграции: в `.env.local` и `.env.test`, а на Vercel без него не поднимется `Db.layer` приложения.
- **Первая строка вывода — хост и база**: видно, та ли это база, до того как скрипт что-то поменяет.
- **Миграции применяет сборка Vercel, на проде и на превью.** `buildCommand` в `vercel.json` при `VERCEL_ENV=production` или `preview` зовёт `NODE_ENV=production pnpm db:migrate` перед `pnpm build`: упавшая миграция оставляет прод на прошлом деплое, а превью не собирается.
- **У превью своя ветка базы Neon.** Интеграция Neon в Vercel на каждую git-ветку превью создаёт ветку базы `preview/<git-ветка>` — копию прода на момент создания — и подставляет её `DATABASE_URL` и `DATABASE_URL_UNPOOLED` в деплой. Миграции PR идут в эту ветку, запись с превью в прод не попадает. Кроны Vercel на превью не запускаются. Ветку базы удаляет `.github/workflows/neon-preview-cleanup.yml` при закрытии PR.

## Эджкейсы

- **Превью без ветки базы мигрировало бы прод.** Если в подключении Neon к проекту для Preview отмечены переменные, но не «Create database branch for deployment», превью получит адрес прода, и миграции из неслитого PR уйдут в прод. Ветвление для Preview должно быть включено, пока превью получают переменные базы.
- **`agentRules: false` в `next.config.ts`.** Иначе `next dev`, запущенный AI-агентом, дописывает в этот `AGENTS.md` английский блок `nextjs-agent-rules` вне шаблона документации пакета и возвращает его после удаления. С этой настройкой `next dev` такой блок из файла удаляет.
- **Клиентские компоненты** (`src/app/page-links.tsx`) не тянут базу: корень `@job-market/database`, `@job-market/geo/server`, `src/runtime.ts` и `src/app/geo/geo-runtime.ts` затянут драйвер базы в браузерный бандл.
- **`LOG_LEVEL` — имя уровня Effect** с заглавной буквы: `All`, `Trace`, `Debug`, `Info`, `Warn`, `Error`, `Fatal`, `None`. Другое значение — ошибка конфигурации: рантайм не соберётся, и каждый `runEffect` вернёт `Error`.
- **Сбой сборки рантайма пишет в лог `runEffect`, а не точка входа:** эффект точки входа тогда не запускается, и запись `'<name> failed'` не пишется. `runEffect` сначала собирает слои (`runtime.contextEffect`) и при сбое пишет `Effect.logError` с `Cause` и `module: 'runtime'` логгером Effect по умолчанию: слой логгера мог не собраться сам. Сбой сборки кешируется, поэтому запись повторяется на каждом `runEffect`.

## Зависимости

- Использует: `@job-market/boards` (`BoardScheduler.layer` в кроне, `ProviderVacancyParser.layer` в потребителе очереди, тег `ProviderVacancyQueue`), `@job-market/vacancies` (`refreshCurrencyRates` и `CurrencyRateFetcher.layer` в кроне курсов), `@job-market/database` (схема гео, `boards`, `provider_vacancies`, `companies`, `Db`, `Db.layer` в рантаймах, `migrateDatabase`), `@job-market/geo` (ключи мест, предки, показ, `searchPlaces`); внешние: `next`, `@mantine/core`, `effect`, `drizzle-orm` (операторы запросов), `@vercel/queue` (отправка и приём сообщений очереди).
- Используют: никто — приложение конечное.

## Команды

| Команда                                                        | Что делает                                                                  |
| -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm --filter @job-market/web dev`                            | поднимает базу из `compose.yaml`, применяет миграции и запускает `next dev` |
| `pnpm --filter @job-market/web db:migrate` (`db:migrate:test`) | применяет миграции к базе из `.env.local` (`.env.test`)                     |

Тестов нет.
