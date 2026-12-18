# Карта системы

Карта по модели C4 в трёх приближениях: система среди внешних сервисов, пакеты монорепозитория и
сервисы внутри пакетов. Как блоки работают вместе в конкретном сценарии, показывают
[страницы фич](README.md#фичи): участники их схем называются так же, как блоки здесь.

## Контекст

Система — одно Next.js-приложение на Vercel: кроны ставят доски в очередь опроса и забирают курсы валют, очередь отдаёт каждую доску на опрос внешнего API, а каждую новую или изменённую вакансию — на разбор моделью, страницы показывают результат из Postgres.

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
  system -->|"кладёт id доски в poll-board, id новой или изменённой вакансии в parse-provider-vacancy"| queues
  queues -->|"POST /api/queues/poll-board и /api/queues/parse-provider-vacancy на сообщение"| system
  system -->|"запускает workflow claude-agent"| github
  dev -->|"задачи, ревью и слияние PR"| github
  dev -->|"конфиги и прогоны эвалов на /evals"| system
  system -->|"запускает workflow evals с номером прогона"| github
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
    agent_evals["@job-market/agent-evals<br>packages/agent-evals"]
    database["@job-market/database<br>packages/database"]
    geo["@job-market/geo<br>packages/geo"]
    vacancies["@job-market/vacancies<br>packages/vacancies"]
  end
  subgraph layer_tooling["tooling"]
    oxfmt_config["@job-market/oxfmt-config<br>packages/oxfmt-config"]
    oxlint_config["@job-market/oxlint-config<br>packages/oxlint-config"]
    typescript_config["@job-market/typescript-config<br>packages/typescript-config"]
  end
  web --> agent_evals
  web --> boards
  web --> database
  web --> geo
  web --> vacancies
  agent_evals --> database
  boards --> database
  boards --> vacancies
  geo --> database
  vacancies --> database
  vacancies --> geo
```

Пакеты `tooling` — общие конфиги форматтера, линтера и TypeScript: от них зависят все пакеты, поэтому стрелки к ним не рисуются.
<!-- generated:packages:end -->

## Сервисы и точки входа

Блоки внутри пакетов и вызовы между ними; стрелка — «вызывает», скруглённые блоки снаружи — внешние системы. Жирное имя — сервис (`Context.Service`), под ним его методы. Сервис зовёт только то, что получил через `yield*` в своём `make`, а запросы к таблице есть только у сервиса этой таблицы: `Boards` — у `boards` и `board_polls`, `ProviderVacancies` — у `provider_vacancies`, `Vacancies` — у `vacancies`, `vacancy_locations` и `vacancy_skills`, `companies` он только читает вместе с `vacancies`. Подпапки `@job-market/boards` — по одной на сервис или сущность.

```mermaid
flowchart LR
  user(["Пользователь сайта"])
  cron("Vercel Cron")
  queues("Vercel Queues<br/><small>топики poll-board, parse-provider-vacancy</small>")

  subgraph web["apps/web · app"]
    pageVacancies["page /vacancies<br/><small>колонка фильтров, плашки</small>"]
    filtersUrl["vacancy-filters-url<br/><small>адрес ⇄ фильтры, без базы</small>"]
    pageGeo["page /geo<br/><small>и страницы стран, регионов, городов</small>"]
    runGeoQuery["runGeoQuery"]
    routeBoards["route cron/api-boards"]
    routePoll["route queues/poll-board"]
    routeParse["route queues/parse-provider-vacancy"]
    routeRates["route cron/currency-rates"]
    routeAgent["route cron/claude-agent"]
    queueLayer["providerVacancyQueueLayer<br/><small>send в Vercel Queues · ключ id:content_hash</small>"]
    pageEvals["page /evals<br/><small>прогоны, попытки, конфиги · пароль</small>"]
    boardQueueLayer["boardQueueLayer<br/><small>send в Vercel Queues · ключ boardId:dueAt</small>"]
  end

  subgraph agentEvals["@job-market/agent-evals · domain"]
    EvalConfigs["<b>EvalConfigs</b><br/><small>list · get · create · update · archive</small>"]
    EvalRuns["<b>EvalRuns</b><br/><small>create · list · get · start · addTasks · task · finish</small>"]
    EvalTrials["<b>EvalTrials</b><br/><small>queue · start · record · closeUnfinished · listByRun · countsByRun · get</small>"]
    EvalGitHub["<b>EvalGitHub</b><br/><small>tasks · layerFiles · fileText · dispatch</small>"]
  end

  subgraph boards["@job-market/boards · pipeline"]
    subgraph scheduler["scheduler/"]
      Scheduler["<b>Scheduler</b><br/><small>run · poll</small>"]
      BoardQueue["<b>BoardQueue</b><br/><small>send · только тег</small>"]
    end
    subgraph fetcher["fetcher/"]
      Fetcher["<b>Fetcher</b><br/><small>run · транзакция опроса · PROVIDERS: greenhouse, ashby</small>"]
    end
    subgraph board["board/"]
      Boards["<b>Boards</b><br/><small>claimDue · load · recordPoll</small>"]
    end
    subgraph providerVacancy["provider-vacancy/"]
      ProviderVacancies["<b>ProviderVacancies</b><br/><small>upsert · closeMissing · load · lockToLink · link · markFailed</small>"]
    end
    subgraph parser["parser/"]
      Parser["<b>Parser</b><br/><small>parse</small>"]
      Extractor["<b>Extractor</b><br/><small>extract · навыки</small>"]
      Queue["<b>Queue</b><br/><small>send · только тег</small>"]
    end
  end

  subgraph vacancies["@job-market/vacancies · domain"]
    subgraph vacancy["vacancy/"]
      Vacancies["<b>Vacancies</b><br/><small>loadOccupationLeaves · save · list · facets · close · reopen</small>"]
    end
    subgraph currencyRate["currency-rate/"]
      CurrencyRates["<b>CurrencyRates</b><br/><small>latestUsd · refresh</small>"]
      CurrencyRateFetcher["<b>CurrencyRateFetcher</b><br/><small>fetchUsdRates</small>"]
    end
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
  pageEvals --> EvalConfigs
  pageEvals --> EvalRuns
  pageEvals --> EvalTrials
  pageEvals --> EvalGitHub
  EvalGitHub --> githubApi
  EvalConfigs --> Db
  EvalRuns --> Db
  EvalTrials --> Db
  cron --> routeBoards
  cron --> routeRates
  cron --> routeAgent
  queues --> routeParse
  queues -->|"POST на сообщение"| routePoll

  routeBoards --> Scheduler
  routePoll -->|"poll(boardId)"| Scheduler
  Scheduler --> Boards
  Scheduler -->|"send(boardId, dueAt)"| BoardQueue
  BoardQueue -.->|"реализация"| boardQueueLayer
  boardQueueLayer --> queues
  Scheduler --> Fetcher
  Fetcher --> greenhouse
  Fetcher --> ashby
  Fetcher --> ProviderVacancies
  Fetcher -->|"close, reopen"| Vacancies
  Fetcher --> Queue
  Queue -.->|"реализация"| queueLayer
  queueLayer --> queues

  routeParse --> Parser
  Parser --> ProviderVacancies
  Parser --> Extractor
  Extractor --> gateway
  Parser -->|"save: новая или обновление"| Vacancies
  Vacancies --> resolvePlaces
  Vacancies -->|"latestUsd"| CurrencyRates

  routeRates -->|"refresh"| CurrencyRates
  CurrencyRates --> CurrencyRateFetcher
  CurrencyRateFetcher --> rates

  routeAgent -->|"workflow_dispatch"| githubApi
  githubApi --> github

  pageGeo --> runGeoQuery
  runGeoQuery --> searchPlaces

  pageVacancies --> filtersUrl
  pageVacancies -->|"list, facets"| Vacancies
  runGeoQuery --> Db
  Boards --> Db
  ProviderVacancies --> Db
  Fetcher -->|"транзакция"| Db
  Parser -->|"транзакция"| Db
  Vacancies -->|"loadOccupationLeaves, save, list, facets, close, reopen"| Db
  CurrencyRates --> Db
  resolvePlaces --> Db
  searchPlaces --> Db
  Db --> neon
```

| Блок | Пакет · папка | Что делает |
| --- | --- | --- |
| `page /vacancies` | `apps/web` | Страница списка вакансий, по 20 на страницу: колонка фильтров с числами у значений, плашки выбранных фильтров; данные берёт из `Vacancies.list` и `Vacancies.facets`. |
| `vacancy-filters-url` | `apps/web` | Список фильтров `VACANCY_FILTERS` и парсеры адреса nuqs `searchParsers`: `loadVacancySearch` (адрес → фильтры и `page`, неизвестное отброшено), `serializeSearch` (фильтры → адрес). |
| `page /geo`, `page /geo/countries/[code]`, `page /geo/regions/[code]`, `page /geo/cities/[id]` | `apps/web` | Гео-справочник: обзор регионов и стран, поиск места, страницы страны, региона и города. |
| `runGeoQuery` | `apps/web` | Запускает запросы гео-страниц в их рантайме с `Db`. |
| `route cron/api-boards` | `apps/web` | Крон раз в 15 минут: только `Scheduler.run`. |
| `route queues/poll-board` | `apps/web` | Потребитель очереди `poll-board`: на сообщение `{ boardId }` зовёт `Scheduler.poll`. |
| `route queues/parse-provider-vacancy` | `apps/web` | Потребитель очереди `parse-provider-vacancy`: на сообщение `{ providerVacancyId }` зовёт `Parser.parse`. |
| `providerVacancyQueueLayer` | `apps/web` | Реализация тега `Queue`: `send('parse-provider-vacancy', { providerVacancyId })` из `@vercel/queue` с ключом идемпотентности `id:content_hash`. |
| `boardQueueLayer` | `apps/web` | Реализация тега `BoardQueue`: `send('poll-board', { boardId })` из `@vercel/queue` с ключом идемпотентности `деплой:boardId:dueAt`. |
| `route cron/currency-rates` | `apps/web` | Крон раз в день: `CurrencyRates.refresh`. |
| `route cron/claude-agent` | `apps/web` | Крон: запускает workflow `claude-agent.yml` через GitHub API. |
| `Scheduler` | `@job-market/boards` · `scheduler/` | `run()` → `{ queued }`: берёт доски, которым пора (`Boards.claimDue`, до 50), и отправляет id каждой в `BoardQueue`. `poll(boardId)` → `ok` с числами, `failed` с ошибкой или `skipped`: читает доску (`Boards.load`), зовёт `Fetcher.run` и пишет итог `Boards.recordPoll`. |
| `BoardQueue` | `@job-market/boards` · `scheduler/` | Тег очереди опроса: `send(boardId, dueAt)`, `dueAt` — `next_run_at`, который поставил `claimDue`. Слоя в пакете нет, реализацию даёт `apps/web`. |
| `Fetcher` | `@job-market/boards` · `fetcher/` | `run(board)`: забирает вакансии одной доски у провайдера из реестра `PROVIDERS`; в одной транзакции пишет их `ProviderVacancies.upsert`, закрывает пропавшие `ProviderVacancies.closeMissing` и `Vacancies.close`, открывает вернувшиеся `Vacancies.reopen`; после неё кладёт в `Queue` id и хеш строк доски, которые ещё `pending`. |
| `Boards` | `@job-market/boards` · `board/` | Сервис таблиц `boards` и `board_polls`: `claimDue(limit)` → `Board[]`, сдвигает им `next_run_at` на час; `load(boardId)` → `Board` или ничего; `recordPoll(board, startedAt, итог)` — строка истории и счётчик сбоев, `last_error`, `next_run_at` доски. |
| `ProviderVacancies` | `@job-market/boards` · `provider-vacancy/` | Сервис таблицы `provider_vacancies`: `upsert(boardId, jobs)` → число новых и изменённых строк, id и хеш строк, которые ещё `pending`, вакансии вернувшихся строк; `closeMissing(boardId, externalIds)` → число закрытых строк и их вакансии; `load(id)`, `lockToLink(id, contentHash)` — блокирует строку, если она `pending`, открыта и с тем же хешем, и возвращает её `vacancyId`, иначе `ProviderVacancyAlreadyParsed`; `link(id, vacancyId)`, `markFailed(id, contentHash, error)`. |
| `Parser` | `@job-market/boards` · `parser/` | `parse(providerVacancyId)` → `ParseReport` (`done`, `failed` или `skipped`): разбирает одну строку и открывает транзакцию записи. |
| `Extractor` | `@job-market/boards` · `parser/` | Извлекает поля вакансии и навыки моделью через Vercel AI Gateway. |
| `Queue` | `@job-market/boards` · `parser/` | Тег очереди разбора: `send(providerVacancyId, contentHash)`. Слоя в пакете нет, реализацию даёт `apps/web`. |
| `Vacancies` | `@job-market/vacancies` · `vacancy/` | Сервис вакансий: `loadOccupationLeaves()`, `save(NewVacancy, vacancyId)` — новая вакансия или обновление той же, с местами по `resolvePlaces`, зарплатой в USD и навыками, `list(фильтры, page)` — страница живых вакансий под фильтрами и их общее число, `facets(фильтры)` — число живых вакансий у каждого значения каждого фильтра и список компаний с живыми вакансиями, `close(vacancyIds, reason)`, `reopen(vacancyIds)` — закрыть и открыть вакансии, закрытые с причиной `gone`. |
| `CurrencyRates` | `@job-market/vacancies` · `currency-rate/` | Сервис таблицы `currency_rates`: `refresh()` загружает курсы к USD через `CurrencyRateFetcher` и записывает их, `latestUsd(валюта, дата)` — последний курс не позже даты. |
| `CurrencyRateFetcher` | `@job-market/vacancies` · `currency-rate/` | Сервис: запрашивает курсы валют к USD из внешнего API. |
| `resolvePlaces` | `@job-market/geo` | Находит места справочника по названиям. |
| `searchPlaces` | `@job-market/geo` | Ищет места по строке запроса для страницы `/geo`. |
| `Db` | `@job-market/database` | Сервис: клиент Drizzle к Postgres по `DATABASE_URL`. |
| `page /evals`, `page /evals/new`, `page /evals/runs/[id]`, `page /evals/trials/[id]`, `page /evals/configs`, `page /evals/configs/[name]`, `page /evals/configs/new` | `apps/web` | Эвалы агента за паролем `EVALS_PASSWORD`: список прогонов, запуск, итог прогона, попытка с диффом против эталона, конфиги и их редактор. |
| `EvalConfigs` | `@job-market/agent-evals` · `config/` | Сервис таблицы `evals.configs`: конфиги агента для эвалов — модель, промпт, инструменты, источники AGENTS.md и skills, свои файлы. |
| `EvalRuns` | `@job-market/agent-evals` · `run/` | Сервис таблиц `evals.runs` и `evals.run_tasks`: создаёт прогон (не больше 30 попыток, один идущий), отдаёт его план workflow, хранит задачи с файлами эталона, закрывает прогон. |
| `EvalTrials` | `@job-market/agent-evals` · `trial/` | Сервис таблицы `evals.trials`: очередь попыток, отметка начала, итог с файлами и логом, списки для страниц. |
| `EvalGitHub` | `@job-market/agent-evals` · `github/` | GitHub API по `GITHUB_DISPATCH_TOKEN`: задачи из `evals/tasks` в main, список AGENTS.md и skills, текст файла из main, запуск workflow `evals.yml`. |
