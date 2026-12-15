# Карта системы

Карта по модели C4 в трёх приближениях: система среди внешних сервисов, пакеты монорепозитория и
сервисы внутри пакетов. Как блоки работают вместе в конкретном сценарии, показывают
[страницы фич](README.md#фичи): участники их схем называются так же, как блоки здесь.

## Контекст

<!-- MAP-AGENT: контекст -->

## Пакеты

Генерируется из `package.json` и тегов в `turbo.json` пакетов: `pnpm docs:generate`. Стрелка — «зависит от».
Пакет может зависеть только от пакетов ниже по слою: `tooling` ← `infra` ← `domain` ← `pipeline` ← `orchestration` ← `app`.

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

<!-- MAP-AGENT: компоненты -->
