# Карта системы

Карта по модели C4 в трёх приближениях: система среди внешних сервисов, пакеты монорепозитория и
сервисы внутри пакетов. Как блоки работают вместе в конкретном сценарии, показывают
[страницы фич](README.md#фичи): участники их схем называются так же, как блоки здесь.

## Контекст

Система — одно Next.js-приложение на Vercel: кроны забирают вакансии и курсы валют из внешних API, очередь отдаёт каждую новую вакансию на разбор моделью, страницы показывают результат из Postgres.

```mermaid
flowchart LR
  user(["Пользователь сайта"])
  dev(["Разработчик"])
  system["<b>job-market</b><br/><small>Next.js на Vercel</small>"]
  cron("Vercel Cron")
  neon[("Neon Postgres")]
  greenhouse("Greenhouse API")
  ashby("Ashby API")
  gateway("Vercel AI Gateway<br/><small>модель Anthropic</small>")
  rates("Currency API<br/><small>cdn.jsdelivr.net</small>")
  queues("Vercel Queues")
  github("GitHub API и Actions")

  user -->|"открывает /vacancies и /geo"| system
  cron -->|"GET /api/cron/* по расписанию"| system
  system -->|"читает и пишет данные"| neon
  system -->|"запрашивает вакансии досок"| greenhouse
  system -->|"запрашивает вакансии досок"| ashby
  system -->|"текст вакансии, ответ — поля вакансии"| gateway
  system -->|"запрашивает курсы к USD"| rates
  system -->|"кладёт id новой вакансии в parse-raw-job"| queues
  queues -->|"POST /api/queues/parse-raw-job на сообщение"| system
  system -->|"запускает workflow claude-agent"| github
  dev -->|"задачи, ревью и слияние PR"| github
```

## Пакеты

Генерируется из `package.json` и тегов в `turbo.json` пакетов: `pnpm docs:generate`. Стрелка — «зависит от».
Пакет может зависеть только от пакетов ниже по слою: `tooling` ← `infra` ← `domain` ← `pipeline` ← `orchestration` ← `app`; в `tooling`, `infra` и `domain` — ещё и от пакетов своего слоя (`turbo.json`, `boundaries`).

<!-- generated:packages:start -->
```mermaid
flowchart TD
  subgraph layer_app["app"]
    web["@job-market/web<br>apps/web"]
  end
  subgraph layer_pipeline["pipeline"]
    boards["@job-market/boards<br>packages/boards"]
  end
  subgraph layer_domain["domain"]
    database["@job-market/database<br>packages/database"]
    geo["@job-market/geo<br>packages/geo"]
    vacancies["@job-market/vacancies<br>packages/vacancies"]
  end
  subgraph layer_tooling["tooling"]
    oxfmt_config["@job-market/oxfmt-config<br>packages/oxfmt-config"]
    oxlint_config["@job-market/oxlint-config<br>packages/oxlint-config"]
    typescript_config["@job-market/typescript-config<br>packages/typescript-config"]
  end
  web --> boards
  web --> database
  web --> geo
  web --> vacancies
  boards --> database
  boards --> vacancies
  geo --> database
  vacancies --> database
  vacancies --> geo
```

Пакеты `tooling` — общие конфиги форматтера, линтера и TypeScript: от них зависят все пакеты, поэтому стрелки к ним не рисуются.
<!-- generated:packages:end -->

## Сервисы и точки входа

Блоки внутри пакетов и вызовы между ними; стрелка — «вызывает», скруглённые блоки снаружи — внешние системы. Жирное имя — сервис (`Context.Service`), под ним его методы. Сервис зовёт только то, что получил через `yield*` в своём `make`, а запросы к таблице есть только у сервиса этой таблицы: `Boards` — у `boards`, `RawJobs` — у `raw_jobs`, `Vacancies` — у `vacancies` и `vacancy_locations`. Подпапки `@job-market/boards` — по одной на сервис или сущность.

```mermaid
flowchart LR
  user(["Пользователь сайта"])
  cron("Vercel Cron")
  queues("Vercel Queues<br/><small>топик parse-raw-job</small>")

  subgraph web["apps/web · app"]
    pageVacancies["page /vacancies"]
    pageGeo["page /geo<br/><small>и страницы стран, регионов, городов</small>"]
    loadVacancyPage["loadVacancyPage"]
    runGeoQuery["runGeoQuery"]
    routeBoards["route cron/api-boards"]
    routeParse["route queues/parse-raw-job"]
    routeRates["route cron/currency-rates"]
    routeAgent["route cron/claude-agent"]
    queueLayer["RawJobQueue.layer<br/><small>send в Vercel Queues</small>"]
  end

  subgraph boards["@job-market/boards · pipeline"]
    subgraph scheduler["scheduler/"]
      BoardScheduler["<b>BoardScheduler</b><br/><small>run</small>"]
    end
    subgraph fetcher["fetcher/"]
      BoardFetcher["<b>BoardFetcher</b><br/><small>run · PROVIDERS: greenhouse, ashby</small>"]
    end
    subgraph board["board/"]
      Boards["<b>Boards</b><br/><small>claimDue</small>"]
    end
    subgraph rawJob["raw-job/"]
      RawJobs["<b>RawJobs</b><br/><small>upsert · load · link · markFailed</small>"]
    end
    subgraph parser["parser/"]
      RawJobParser["<b>RawJobParser</b><br/><small>parse</small>"]
      RawJobExtractor["<b>RawJobExtractor</b><br/><small>extract</small>"]
      RawJobQueue["<b>RawJobQueue</b><br/><small>send · только тег</small>"]
    end
  end

  subgraph vacancies["@job-market/vacancies · domain"]
    Vacancies["<b>Vacancies</b><br/><small>loadOccupationLeaves · locatePlaces · save</small>"]
    refreshCurrencyRates["refreshCurrencyRates"]
    CurrencyRateFetcher["<b>CurrencyRateFetcher</b><br/><small>fetchUsdRates</small>"]
  end

  subgraph geo["@job-market/geo · domain"]
    resolvePlaces["resolvePlaces"]
    searchPlaces["searchPlaces"]
  end

  subgraph database["@job-market/database · domain"]
    Db["<b>Db</b><br/><small>Drizzle поверх PgClient</small>"]
  end

  neon[("Neon Postgres")]
  greenhouse("Greenhouse API")
  ashby("Ashby API")
  gateway("Vercel AI Gateway")
  rates("Currency API")
  githubApi("GitHub API")
  github("GitHub Actions")

  user --> pageVacancies
  user --> pageGeo
  cron --> routeBoards
  cron --> routeRates
  cron --> routeAgent
  queues --> routeParse

  routeBoards --> BoardScheduler
  BoardScheduler --> Boards
  BoardScheduler --> BoardFetcher
  BoardFetcher --> greenhouse
  BoardFetcher --> ashby
  BoardFetcher --> RawJobs
  BoardFetcher --> RawJobQueue
  RawJobQueue -.->|"реализация"| queueLayer
  queueLayer --> queues

  routeParse --> RawJobParser
  RawJobParser --> RawJobs
  RawJobParser --> RawJobExtractor
  RawJobExtractor --> gateway
  RawJobParser --> Vacancies
  Vacancies --> resolvePlaces

  routeRates --> refreshCurrencyRates
  refreshCurrencyRates --> CurrencyRateFetcher
  CurrencyRateFetcher --> rates

  routeAgent -->|"workflow_dispatch"| githubApi
  githubApi --> github

  pageGeo --> runGeoQuery
  runGeoQuery --> searchPlaces

  pageVacancies --> loadVacancyPage
  loadVacancyPage --> Db
  runGeoQuery --> Db
  Boards --> Db
  RawJobs --> Db
  RawJobParser -->|"транзакция"| Db
  Vacancies --> Db
  refreshCurrencyRates --> Db
  resolvePlaces --> Db
  searchPlaces --> Db
  Db --> neon
```

| Блок | Пакет · папка | Что делает |
| --- | --- | --- |
| `page /vacancies` | `apps/web` | Страница списка вакансий, по 20 на страницу, данные читает через `Db`. |
| `page /geo` | `apps/web` | Гео-справочник: обзор регионов и стран, поиск места, страницы страны, региона и города. |
| `loadVacancyPage` | `apps/web` | Читает страницу открытых вакансий и их общее число. |
| `runGeoQuery` | `apps/web` | Запускает запросы гео-страниц в их рантайме с `Db`. |
| `route cron/api-boards` | `apps/web` | Крон раз в 15 минут: только `BoardScheduler.run`. |
| `route queues/parse-raw-job` | `apps/web` | Потребитель очереди `parse-raw-job`: на сообщение `{ rawJobId }` зовёт `RawJobParser.parse`. |
| `RawJobQueue.layer` | `apps/web` | Реализация тега `RawJobQueue`: `send('parse-raw-job', { rawJobId })` из `@vercel/queue`. |
| `route cron/currency-rates` | `apps/web` | Крон раз в день: `refreshCurrencyRates`. |
| `route cron/claude-agent` | `apps/web` | Крон: запускает workflow `claude-agent.yml` через GitHub API. |
| `BoardScheduler` | `@job-market/boards` · `scheduler/` | `run()`: берёт доски, которым пора (`Boards.claimDue`), и для каждой зовёт `BoardFetcher.run`; итог — сколько досок опрошено и упало, сколько вакансий новых. |
| `BoardFetcher` | `@job-market/boards` · `fetcher/` | `run(board)`: забирает вакансии одной доски у провайдера из реестра `PROVIDERS`, пишет их `RawJobs.upsert`, id новых строк кладёт в `RawJobQueue`. |
| `Boards` | `@job-market/boards` · `board/` | Сервис таблицы `boards`: `claimDue(limit)` → `Board[]`. |
| `RawJobs` | `@job-market/boards` · `raw-job/` | Сервис таблицы `raw_jobs`: `upsert(boardId, jobs)` → id новых строк, `load(id)`, `link(id, vacancyId)`, `markFailed(id, error)`. |
| `RawJobParser` | `@job-market/boards` · `parser/` | `parse(rawJobId)` → `ParseReport` (`done`, `failed` или `skipped`): разбирает одну строку и открывает транзакцию записи. |
| `RawJobExtractor` | `@job-market/boards` · `parser/` | Извлекает поля вакансии моделью через Vercel AI Gateway. |
| `RawJobQueue` | `@job-market/boards` · `parser/` | Тег очереди разбора: `send(rawJobId)`. Слоя в пакете нет, реализацию даёт `apps/web`. |
| `Vacancies` | `@job-market/vacancies` | Сервис вакансий: `loadOccupationLeaves()`, `locatePlaces(названия)`, `save(черновик)` с зарплатой в USD и локациями. |
| `refreshCurrencyRates` | `@job-market/vacancies` | Загружает курсы к USD и записывает их в `currency_rates`. |
| `CurrencyRateFetcher` | `@job-market/vacancies` | Сервис: запрашивает курсы валют к USD из внешнего API. |
| `resolvePlaces` | `@job-market/geo` | Находит места справочника по названиям. |
| `searchPlaces` | `@job-market/geo` | Ищет места по строке запроса для страницы `/geo`. |
| `Db` | `@job-market/database` | Сервис: клиент Drizzle к Postgres по `DATABASE_URL`. |
