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
  system -->|"кладёт id новой вакансии в parse-provider-vacancy"| queues
  queues -->|"POST /api/queues/parse-provider-vacancy на сообщение"| system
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

Блоки внутри пакетов и вызовы между ними; стрелка — «вызывает», скруглённые блоки снаружи — внешние системы. Жирное имя — сервис (`Context.Service`), под ним его методы. Сервис зовёт только то, что получил через `yield*` в своём `make`, а запросы к таблице есть только у сервиса этой таблицы: `Boards` — у `boards`, `ProviderVacancies` — у `provider_vacancies`, `Vacancies` — у `vacancies` и `vacancy_locations`. Подпапки `@job-market/boards` — по одной на сервис или сущность.

```mermaid
flowchart LR
  user(["Пользователь сайта"])
  cron("Vercel Cron")
  queues("Vercel Queues<br/><small>топик parse-provider-vacancy</small>")

  subgraph web["apps/web · app"]
    pageVacancies["page /vacancies"]
    pageGeo["page /geo<br/><small>и страницы стран, регионов, городов</small>"]
    pageEvals["page /evals<br/><small>прогоны, попытки, конфиги</small>"]
    evalsActions["server actions<br/><small>launchRun, saveConfig, cancelRun</small>"]
    EvalsGitHub["<b>EvalsGitHub</b><br/><small>json, file, post</small>"]
    EvalConfigs["<b>EvalConfigs</b><br/><small>list, byName, byNames, insert</small>"]
    loadVacancyPage["loadVacancyPage"]
    runGeoQuery["runGeoQuery"]
    routeBoards["route cron/api-boards"]
    routeParse["route queues/parse-provider-vacancy"]
    routeRates["route cron/currency-rates"]
    routeAgent["route cron/claude-agent"]
    queueLayer["providerVacancyQueueLayer<br/><small>send в Vercel Queues</small>"]
  end

  subgraph boards["@job-market/boards · pipeline"]
    subgraph scheduler["scheduler/"]
      Scheduler["<b>Scheduler</b><br/><small>run</small>"]
    end
    subgraph fetcher["fetcher/"]
      Fetcher["<b>Fetcher</b><br/><small>run · PROVIDERS: greenhouse, ashby</small>"]
    end
    subgraph board["board/"]
      Boards["<b>Boards</b><br/><small>claimDue</small>"]
    end
    subgraph providerVacancy["provider-vacancy/"]
      ProviderVacancies["<b>ProviderVacancies</b><br/><small>upsert · load · link · markFailed</small>"]
    end
    subgraph parser["parser/"]
      Parser["<b>Parser</b><br/><small>parse</small>"]
      Extractor["<b>Extractor</b><br/><small>extract</small>"]
      Queue["<b>Queue</b><br/><small>send · только тег</small>"]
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
  user --> pageEvals
  cron --> routeBoards
  cron --> routeRates
  cron --> routeAgent
  queues --> routeParse

  routeBoards --> Scheduler
  Scheduler --> Boards
  Scheduler --> Fetcher
  Fetcher --> greenhouse
  Fetcher --> ashby
  Fetcher --> ProviderVacancies
  Fetcher --> Queue
  Queue -.->|"реализация"| queueLayer
  queueLayer --> queues

  routeParse --> Parser
  Parser --> ProviderVacancies
  Parser --> Extractor
  Extractor --> gateway
  Parser --> Vacancies
  Vacancies --> resolvePlaces

  routeRates --> refreshCurrencyRates
  refreshCurrencyRates --> CurrencyRateFetcher
  CurrencyRateFetcher --> rates

  routeAgent -->|"workflow_dispatch"| githubApi
  githubApi --> github

  pageGeo --> runGeoQuery
  runGeoQuery --> searchPlaces

  pageEvals --> evalsActions
  evalsActions --> EvalsGitHub
  evalsActions --> EvalConfigs
  pageEvals --> EvalsGitHub
  EvalsGitHub -->|"REST, workflow_dispatch"| githubApi
  pageEvals --> EvalConfigs
  EvalConfigs --> Db
  pageVacancies --> loadVacancyPage
  loadVacancyPage --> Db
  runGeoQuery --> Db
  Boards --> Db
  ProviderVacancies --> Db
  Parser -->|"транзакция"| Db
  Vacancies --> Db
  refreshCurrencyRates --> Db
  resolvePlaces --> Db
  searchPlaces --> Db
  Db --> neon
```

| Блок | Пакет · папка | Что делает |
| --- | --- | --- |
| `page /vacancies` | `apps/web` | Страница списка вакансий, по 20 на страницу, данные читает через `Db`. |
| `page /geo`, `page /geo/countries/[code]`, `page /geo/regions/[code]`, `page /geo/cities/[id]` | `apps/web` | Гео-справочник: обзор регионов и стран, поиск места, страницы страны, региона и города. |
| `page /evals`, `page /evals/new`, `page /evals/runs/[id]`, `page /evals/runs/[id]/compare`, `page /evals/runs/[id]/[task]/[config]/[repeat]`, `page /evals/configs`, `page /evals/configs/new`, `page /evals/configs/[name]` | `apps/web` | Эвалы агента за паролем: прогоны, попытки с диффами, запуск, конфиги в `eval_configs`. |
| `launchRun`, `saveConfig`, `cancelRun` | `apps/web` | Server actions эвалов: запуск прогона, сохранение копии конфига, остановка прогона. |
| `EvalsGitHub` | `apps/web` | Сервис: запросы к GitHub API с `GITHUB_DISPATCH_TOKEN` — прогоны, задания, refs, артефакты, запуск. |
| `EvalConfigs` | `apps/web` | Сервис таблицы `eval_configs`: список, конфиг по имени, конфиги по именам, вставка копии. |
| `loadVacancyPage` | `apps/web` | Читает страницу открытых вакансий и их общее число. |
| `runGeoQuery` | `apps/web` | Запускает запросы гео-страниц в их рантайме с `Db`. |
| `route cron/api-boards` | `apps/web` | Крон раз в 15 минут: только `Scheduler.run`. |
| `route queues/parse-provider-vacancy` | `apps/web` | Потребитель очереди `parse-provider-vacancy`: на сообщение `{ providerVacancyId }` зовёт `Parser.parse`. |
| `providerVacancyQueueLayer` | `apps/web` | Реализация тега `Queue`: `send('parse-provider-vacancy', { providerVacancyId })` из `@vercel/queue`. |
| `route cron/currency-rates` | `apps/web` | Крон раз в день: `refreshCurrencyRates`. |
| `route cron/claude-agent` | `apps/web` | Крон: запускает workflow `claude-agent.yml` через GitHub API. |
| `Scheduler` | `@job-market/boards` · `scheduler/` | `run()`: берёт доски, которым пора (`Boards.claimDue`), и для каждой зовёт `Fetcher.run`; итог — сколько досок опрошено и упало, сколько вакансий новых. |
| `Fetcher` | `@job-market/boards` · `fetcher/` | `run(board)`: забирает вакансии одной доски у провайдера из реестра `PROVIDERS`, пишет их `ProviderVacancies.upsert`, id всех строк доски, которые ещё `pending`, кладёт в `Queue`. |
| `Boards` | `@job-market/boards` · `board/` | Сервис таблицы `boards`: `claimDue(limit)` → `Board[]`. |
| `ProviderVacancies` | `@job-market/boards` · `provider-vacancy/` | Сервис таблицы `provider_vacancies`: `upsert(boardId, jobs)` → число новых строк и id всех строк доски, которые ещё `pending`, `load(id)`, `link(id, vacancyId)`, `markFailed(id, error)`. |
| `Parser` | `@job-market/boards` · `parser/` | `parse(providerVacancyId)` → `ParseReport` (`done`, `failed` или `skipped`): разбирает одну строку и открывает транзакцию записи. |
| `Extractor` | `@job-market/boards` · `parser/` | Извлекает поля вакансии моделью через Vercel AI Gateway. |
| `Queue` | `@job-market/boards` · `parser/` | Тег очереди разбора: `send(providerVacancyId)`. Слоя в пакете нет, реализацию даёт `apps/web`. |
| `Vacancies` | `@job-market/vacancies` | Сервис вакансий: `loadOccupationLeaves()`, `locatePlaces(названия)`, `save(NewVacancy)` с зарплатой в USD и локациями. |
| `refreshCurrencyRates` | `@job-market/vacancies` | Загружает курсы к USD и записывает их в `currency_rates`. |
| `CurrencyRateFetcher` | `@job-market/vacancies` | Сервис: запрашивает курсы валют к USD из внешнего API. |
| `resolvePlaces` | `@job-market/geo` | Находит места справочника по названиям. |
| `searchPlaces` | `@job-market/geo` | Ищет места по строке запроса для страницы `/geo`. |
| `Db` | `@job-market/database` | Сервис: клиент Drizzle к Postgres по `DATABASE_URL`. |
