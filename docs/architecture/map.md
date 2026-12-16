# Карта системы

Карта по модели C4 в трёх приближениях: система среди внешних сервисов, пакеты монорепозитория и
сервисы внутри пакетов. Как блоки работают вместе в конкретном сценарии, показывают
[страницы фич](README.md#фичи): участники их схем называются так же, как блоки здесь.

## Контекст

Система — одно Next.js-приложение на Vercel: кроны забирают вакансии и курсы валют из внешних API и разбирают вакансии моделью, страницы показывают результат из Postgres.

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
  github("GitHub API и Actions")

  user -->|"открывает /vacancies и /geo"| system
  cron -->|"GET /api/cron/* по расписанию"| system
  system -->|"читает и пишет данные"| neon
  system -->|"запрашивает вакансии досок"| greenhouse
  system -->|"запрашивает вакансии досок"| ashby
  system -->|"текст вакансии, ответ — поля вакансии"| gateway
  system -->|"запрашивает курсы к USD"| rates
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
    api_boards["@job-market/api-boards<br>packages/api-boards"]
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
  web --> api_boards
  web --> database
  web --> geo
  web --> vacancies
  api_boards --> database
  api_boards --> vacancies
  geo --> database
  vacancies --> database
  vacancies --> geo
```

Пакеты `tooling` — общие конфиги форматтера, линтера и TypeScript: от них зависят все пакеты, поэтому стрелки к ним не рисуются.
<!-- generated:packages:end -->

## Сервисы и точки входа

Блоки внутри пакетов и вызовы между ними; стрелка — «вызывает», скруглённые блоки снаружи — внешние системы.

```mermaid
flowchart LR
  user(["Пользователь сайта"])
  cron("Vercel Cron")

  subgraph web["apps/web · app"]
    pageVacancies["page /vacancies"]
    pageGeo["page /geo<br/><small>и страницы стран, регионов, городов</small>"]
    pageEvals["page /evals<br/><small>прогоны, попытки, конфиги</small>"]
    EvalsGitHub["<b>EvalsGitHub</b><br/><small>json, file, post</small>"]
    loadVacancyPage["loadVacancyPage"]
    runGeoQuery["runGeoQuery"]
    routeBoards["route cron/api-boards"]
    routeRates["route cron/currency-rates"]
    routeAgent["route cron/claude-agent"]
  end

  subgraph apiBoards["@job-market/api-boards · pipeline"]
    runBoardPipeline["runBoardPipeline"]
    BoardFetcher["<b>BoardFetcher</b><br/><small>fetchJobs</small>"]
    runRawJobParsing["runRawJobParsing"]
    RawJobExtractor["<b>RawJobExtractor</b><br/><small>extract</small>"]
  end

  subgraph vacancies["@job-market/vacancies · domain"]
    loadOccupationLeaves["loadOccupationLeaves"]
    locatePlaces["locatePlaces"]
    saveVacancy["saveVacancy"]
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

  routeBoards --> runBoardPipeline
  routeBoards --> runRawJobParsing
  runBoardPipeline --> BoardFetcher
  BoardFetcher --> greenhouse
  BoardFetcher --> ashby
  runRawJobParsing --> loadOccupationLeaves
  runRawJobParsing --> RawJobExtractor
  RawJobExtractor --> gateway
  runRawJobParsing --> locatePlaces
  locatePlaces --> resolvePlaces
  runRawJobParsing --> saveVacancy

  routeRates --> refreshCurrencyRates
  refreshCurrencyRates --> CurrencyRateFetcher
  CurrencyRateFetcher --> rates

  routeAgent -->|"workflow_dispatch"| githubApi
  githubApi --> github

  pageGeo --> runGeoQuery
  runGeoQuery --> searchPlaces

  pageEvals --> EvalsGitHub
  EvalsGitHub -->|"REST, workflow_dispatch"| githubApi
  pageEvals --> Db
  pageVacancies --> loadVacancyPage
  loadVacancyPage --> Db
  runGeoQuery --> Db
  runBoardPipeline --> Db
  runRawJobParsing --> Db
  loadOccupationLeaves --> Db
  saveVacancy --> Db
  refreshCurrencyRates --> Db
  resolvePlaces --> Db
  searchPlaces --> Db
  Db --> neon
```

| Блок | Пакет | Что делает |
| --- | --- | --- |
| `page /vacancies` | `apps/web` | Страница списка вакансий, по 20 на страницу, данные читает через `Db`. |
| `page /geo` | `apps/web` | Гео-справочник: обзор регионов и стран, поиск места, страницы страны, региона и города. |
| `page /evals` | `apps/web` | Эвалы агента за паролем: прогоны, попытки с диффами, запуск, конфиги в `eval_configs`. |
| `EvalsGitHub` | `apps/web` | Сервис: запросы к GitHub API с `GITHUB_DISPATCH_TOKEN` — прогоны, задания, refs, артефакты, запуск. |
| `loadVacancyPage` | `apps/web` | Читает страницу открытых вакансий и их общее число. |
| `runGeoQuery` | `apps/web` | Запускает запросы гео-страниц в их рантайме с `Db`. |
| `route cron/api-boards` | `apps/web` | Крон раз в 15 минут: `runBoardPipeline`, затем `runRawJobParsing`. |
| `route cron/currency-rates` | `apps/web` | Крон раз в день: `refreshCurrencyRates`. |
| `route cron/claude-agent` | `apps/web` | Крон: запускает workflow `claude-agent.yml` через GitHub API. |
| `runBoardPipeline` | `@job-market/api-boards` | Берёт доски, которым пора опроситься, и сохраняет их вакансии в `raw_jobs`. |
| `BoardFetcher` | `@job-market/api-boards` | Сервис: забирает вакансии одной доски из Greenhouse или Ashby. |
| `runRawJobParsing` | `@job-market/api-boards` | Разбирает необработанные `raw_jobs` моделью и сохраняет вакансии. |
| `RawJobExtractor` | `@job-market/api-boards` | Сервис: извлекает поля вакансии моделью через Vercel AI Gateway. |
| `loadOccupationLeaves` | `@job-market/vacancies` | Читает листья каталога профессий для подсказки модели. |
| `locatePlaces` | `@job-market/vacancies` | Превращает названия мест из ответа модели в места справочника. |
| `saveVacancy` | `@job-market/vacancies` | Сохраняет вакансию с зарплатой в USD в месяц и её локациями. |
| `refreshCurrencyRates` | `@job-market/vacancies` | Загружает курсы к USD и записывает их в `currency_rates`. |
| `CurrencyRateFetcher` | `@job-market/vacancies` | Сервис: запрашивает курсы валют к USD из внешнего API. |
| `resolvePlaces` | `@job-market/geo` | Находит места справочника по названиям. |
| `searchPlaces` | `@job-market/geo` | Ищет места по строке запроса для страницы `/geo`. |
| `Db` | `@job-market/database` | Сервис: клиент Drizzle к Postgres по `DATABASE_URL`. |
