# База данных

> Страница сгенерирована `pnpm docs:generate` из схемы drizzle в `packages/database/src/schema`: руками не правится. Описания таблиц, столбцов, ограничений и индексов лежат рядом с таблицами, в файлах `*.description.ts` (`describeTable`). `pnpm check` падает, если страница разошлась с кодом.

Таблицы без схемы Postgres лежат в `public`. Стрелка на схеме подписана столбцом внешнего ключа.

## ER-схема

```mermaid
erDiagram
  vacancies |o--o{ vacancies : "duplicate_of_id"
  occupations ||--o{ vacancies : "occupation_id"
  companies |o--o{ vacancies : "company_id"
  vacancies ||--o{ vacancy_skills : "vacancy_id"
  skills |o--o{ vacancy_skills : "skill_id"
  vacancies ||--o{ vacancy_locations : "vacancy_id"
  geo_regions |o--o{ vacancy_locations : "region_code"
  geo_countries |o--o{ vacancy_locations : "country_code"
  geo_cities |o--o{ vacancy_locations : "city_id, country_code"
  occupations |o--o{ occupations : "parent_id"
  geo_regions ||--o{ geo_region_countries : "region_code"
  geo_countries ||--o{ geo_region_countries : "country_code"
  geo_countries ||--o{ geo_cities : "country_code"
  geo_countries |o--o{ geo_aliases : "country_code"
  geo_regions |o--o{ geo_aliases : "region_code"
  geo_cities |o--o{ geo_aliases : "city_id"
  companies ||--o{ api_boards_boards : "company_id"
  api_boards_boards ||--o{ api_boards_board_polls : "board_id"
  api_boards_boards ||--o{ api_boards_provider_vacancies : "board_id"
  vacancies |o--o| api_boards_provider_vacancies : "vacancy_id"
  evals_runs ||--o{ evals_run_tasks : "run_id"
  evals_runs ||--o{ evals_trials : "run_id"
  vacancies {
    uuid id PK
    text source
    text source_url
    text source_name
    timestamptz posted_at
    timestamptz expires_at
    timestamptz closed_at
    text closed_reason
    char(2) language
    text requisition_id
    text fingerprint
    uuid duplicate_of_id FK
    text title
    text occupation_id FK
    text suggested_occupation
    text[] seniorities
    smallint experience_years_min
    text company
    text company_url
    uuid company_id FK
    text hiring_party
    text workplace
    boolean is_remote_from_anywhere
    text[] locations
    text[] work_hours
    text[] contract_types
    numeric salary_min
    numeric salary_max
    text salary_currency
    text salary_period
    boolean salary_gross
    text salary_source
    numeric salary_month_min_usd
    numeric salary_month_max_usd
    text salary_raw
    boolean equity
    jsonb languages
    boolean relocation
    boolean visa_sponsorship
    jsonb apply
    text summary
    text[] responsibilities
    text[] requirements
    text[] benefits
    tsvector search_vector
    timestamptz created_at
    timestamptz updated_at
  }
  vacancy_skills {
    uuid vacancy_id PK, FK
    smallint position PK
    text raw
    boolean required
    uuid skill_id FK
  }
  vacancy_locations {
    uuid vacancy_id PK, FK
    smallint position PK
    text role
    text resolution
    text region_code FK
    char(2) country_code FK
    integer city_id FK
    text raw
  }
  companies {
    uuid id PK
    text name
    timestamptz created_at
    timestamptz updated_at
  }
  occupations {
    text id PK
    text parent_id FK
    text name
    text description
    timestamptz archived_at
    timestamptz created_at
    timestamptz updated_at
  }
  skills {
    uuid id PK
    text slug UK
    text name
  }
  currency_rates {
    date date PK
    text currency PK
    numeric usd_rate
  }
  geo_countries {
    char(2) code PK
    char(3) iso3 UK
    integer geoname_id UK
    char(2) continent
    text name_en
    text name_ru
    bigint population
  }
  geo_regions {
    text code PK
    text name_en
    text name_ru
    text description
    timestamptz archived_at
  }
  geo_region_countries {
    text region_code PK, FK
    char(2) country_code PK, FK
  }
  geo_cities {
    integer id PK
    char(2) country_code FK
    text admin1_code
    text name
    text name_en
    text name_ru
    float8 lat
    float8 lng
    integer population
    text timezone
    timestamptz archived_at
  }
  geo_aliases {
    integer id PK
    text normalized
    text alias
    text lang
    text source
    char(2) country_code FK
    text region_code FK
    integer city_id FK
  }
  api_boards_boards {
    uuid id PK
    text provider
    text url UK
    text name
    uuid company_id FK
    boolean enabled
    integer interval_minutes
    timestamptz next_run_at
    timestamptz last_fetched_at
    timestamptz last_success_at
    integer consecutive_failures
    text last_error
    timestamptz created_at
    timestamptz updated_at
  }
  api_boards_board_polls {
    uuid id PK
    uuid board_id FK
    text status
    timestamptz started_at
    timestamptz finished_at
    integer fetched
    integer inserted
    integer changed
    integer closed
    integer queued
    text error
  }
  api_boards_provider_vacancies {
    uuid id PK
    uuid board_id FK
    text external_id
    text url
    text title
    text[] locations
    text workplace
    numeric salary_min
    numeric salary_max
    text salary_currency
    text salary_period
    text content
    timestamptz published_at
    timestamptz expires_at
    jsonb raw
    text content_hash
    timestamptz closed_at
    uuid vacancy_id FK, UK
    text status
    integer attempts
    timestamptz processed_at
    text last_error
    timestamptz created_at
    timestamptz updated_at
  }
  evals_configs {
    text name PK
    text description
    jsonb settings
    text based_on
    timestamptz created_at
    timestamptz updated_at
    timestamptz archived_at
  }
  evals_runs {
    integer id PK
    text goal
    text status
    text[] tasks
    integer repeats
    jsonb configs
    text baseline_config
    text github_run_url
    text error
    timestamptz created_at
    timestamptz started_at
    timestamptz finished_at
  }
  evals_run_tasks {
    integer run_id PK, FK
    text task PK
    integer issue
    text title
    text instruction
    text base_sha
    text reference_sha
    jsonb reference_files
  }
  evals_trials {
    integer id PK
    integer run_id FK
    text task
    text config
    integer repeat
    text status
    text verdict
    jsonb result
    jsonb files
    jsonb log
    jsonb outputs
    text job_url
    timestamptz started_at
    timestamptz finished_at
  }
```

## Схема `public`

### vacancies

Вакансия, извлечённая из строки источника. Ссылку держит строка источника (`api_boards.provider_vacancies.vacancy_id`), а вакансия знает только вид источника; ссылка, дата и название источника скопированы сюда, чтобы лента и поиск читали одну таблицу. Статус не хранится: открыта — `closed_at IS NULL AND (expires_at IS NULL OR expires_at > now())`.

Тип строки — `Vacancy`, новой строки для вставки — `NewVacancy` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id вакансии. |
| `source` | `text` | NOT NULL |  | Вид источника: `api` — строка `api_boards.provider_vacancies` с этим `vacancy_id`. |
| `source_url` | `text` | NOT NULL |  | Ссылка на вакансию в источнике. |
| `source_name` | `text` | NOT NULL |  | Название источника: для доски — `api_boards.boards.name`. |
| `posted_at` | `timestamptz` | NOT NULL |  | Первая публикация в источнике. |
| `expires_at` | `timestamptz` | NULL |  | Срок приёма откликов из источника. |
| `closed_at` | `timestamptz` | NULL |  | Когда вакансия закрылась; NULL — не закрыта. Сейчас пишет только опрос досок: пропавшую с доски закрывает с причиной `gone`, вернувшуюся открывает. |
| `closed_reason` | `text` | NULL |  | Почему закрылась: `gone` — пропала из источника, `source_closed` — источник отдал её закрытой, `expired` — прошёл `expires_at`, `manual` — закрыли руками. |
| `language` | `char(2)` | NOT NULL |  | Язык текста вакансии, ISO 639-1; определяет модель. |
| `requisition_id` | `text` | NULL |  | Id заявки на найм у работодателя, если источник его отдаёт. Сейчас не пишется. |
| `fingerprint` | `text` | NOT NULL |  | SHA-256 нормализованных компании и названия: поиск кандидатов в дубли. |
| `duplicate_of_id` **FK** | `uuid` | NULL |  | Оригинал, если вакансия — дубль той же вакансии из другого источника. Дубль ссылается прямо на оригинал, цепочек нет. Сейчас не пишется: дубли не ищутся. → `vacancies.id`, `ON DELETE SET NULL`. |
| `title` | `text` | NOT NULL |  | Название роли. |
| `occupation_id` **FK** | `text` | NOT NULL |  | Профессия: лист дерева `occupations`; `root`, если модель не выбрала подходящий лист. → `occupations.id`, `ON DELETE RESTRICT`. |
| `suggested_occupation` | `text` | NULL |  | Профессия словами модели, если подходящего листа в дереве нет. |
| `seniorities` | `text[]` | NOT NULL | `'{}'::text[]` | Грейды роли (`SENIORITIES`): «Middle/Senior» — два значения, стажировка — `intern`. |
| `experience_years_min` | `smallint` | NULL |  | Нижняя граница лет опыта. |
| `company` | `text` | NULL |  | Компания словами текста; у вакансии с доски — название компании доски. |
| `company_url` | `text` | NULL |  | Сайт компании, если он есть в тексте. |
| `company_id` **FK** | `uuid` | NULL |  | Компания из справочника; у вакансии с доски — компания доски. → `companies.id`, `ON DELETE RESTRICT`. |
| `hiring_party` | `text` | NOT NULL |  | Кто нанимает: `employer` — сама компания, `agency` — агентство или рекрутёр, `unknown` — не понять. |
| `workplace` | `text` | NULL |  | Формат работы `remote`, `hybrid` или `onsite`; из API, если он его отдаёт, иначе из текста. |
| `is_remote_from_anywhere` | `boolean` | NOT NULL |  | Можно работать из любой страны: среди мест есть «откуда угодно». |
| `locations` | `text[]` | NOT NULL | `'{}'::text[]` | Места словами текста по порядку, включая «откуда угодно»: копия для показа. |
| `work_hours` | `text[]` | NOT NULL | `'{}'::text[]` | Объём работы: `full_time`, `part_time`. |
| `contract_types` | `text[]` | NOT NULL | `'{}'::text[]` | Форма найма: `employee` — штат, `contractor` — контракт или B2B, `freelance` — проект, `temporary` — срочный найм. |
| `salary_min` | `numeric` | NULL |  | Нижняя граница базовой вилки, как в источнике. |
| `salary_max` | `numeric` | NULL |  | Верхняя граница базовой вилки, как в источнике. |
| `salary_currency` | `text` | NULL |  | Валюта вилки: из текста — код ISO 4217 заглавными, от провайдера — как в `api_boards.provider_vacancies.salary_currency`, без проверки. |
| `salary_period` | `text` | NULL |  | Период вилки: `hour`, `day`, `week`, `month`, `year`. |
| `salary_gross` | `boolean` | NULL |  | `true` — до налогов, `false` — на руки; NULL — не сказано. |
| `salary_source` | `text` | NULL |  | Откуда вилка: `provider` — из полей API, `text` — из описания. |
| `salary_month_min_usd` | `numeric` | NULL |  | Нижняя граница в USD за месяц для фильтра и сортировки: период × коэффициент × курс из `currency_rates`. NULL, если нет периода или курса. |
| `salary_month_max_usd` | `numeric` | NULL |  | Верхняя граница в USD за месяц, считается как `salary_month_min_usd`. |
| `salary_raw` | `text` | NULL |  | Зарплата дословно, как в тексте. |
| `equity` | `boolean` | NULL |  | Предлагают долю или опционы; NULL — не сказано. |
| `languages` | `jsonb` | NOT NULL | `'[]'::jsonb` | Языки, которые требуют от кандидата: `[{code, level}]`, `code` — ISO 639-1, `level` — CEFR или `native`. |
| `relocation` | `boolean` | NULL |  | Помогают с переездом; NULL — не сказано. |
| `visa_sponsorship` | `boolean` | NULL |  | Спонсируют визу; NULL — не сказано. |
| `apply` | `jsonb` | NOT NULL |  | Как откликнуться: `{urls, emails, directMessage}`. |
| `summary` | `text` | NOT NULL |  | Одно-два предложения на русском: чем занимается команда и что делать на роли. |
| `responsibilities` | `text[]` | NOT NULL | `'{}'::text[]` | Обязанности пунктами, на языке вакансии. |
| `requirements` | `text[]` | NOT NULL | `'{}'::text[]` | Требования пунктами, на языке вакансии. |
| `benefits` | `text[]` | NOT NULL | `'{}'::text[]` | Условия и бонусы пунктами, на языке вакансии. |
| `search_vector` | `tsvector` | NOT NULL |  | Полнотекстовый поиск по словарям `russian` и `english`: вес A — название, B — компания и навыки, C — `summary`, обязанности, требования и условия, D — описание из строки источника. Строит код при записи. |
| `created_at` | `timestamptz` | NOT NULL | `now()` | Когда вакансию извлекли. |
| `updated_at` | `timestamptz` | NOT NULL | `now()` | Когда строку меняли последний раз. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `vacancies_source_check` | `"source" IN ('api')` | Только известные виды источников (`VACANCY_SOURCES`). |
| CHECK `vacancies_closed_reason_presence_check` | `("closed_at" IS NULL) = ("closed_reason" IS NULL)` | Причина закрытия есть ровно у закрытой вакансии. |
| CHECK `vacancies_closed_reason_check` | `"closed_reason" IN ('gone', 'source_closed', 'expired', 'manual')` | Только известные причины закрытия (`VACANCY_CLOSED_REASONS`). |
| CHECK `vacancies_seniorities_check` | `"seniorities" <@ ARRAY['intern', 'junior', 'middle', 'senior', 'lead', 'principal', 'head']` | Только известные грейды (`SENIORITIES`). |
| CHECK `vacancies_hiring_party_check` | `"hiring_party" IN ('employer', 'agency', 'unknown')` | Только известные стороны найма (`HIRING_PARTIES`). |
| CHECK `vacancies_workplace_check` | `"workplace" IN ('remote', 'hybrid', 'onsite')` | Только известные форматы работы (`WORKPLACES`). |
| CHECK `vacancies_work_hours_check` | `"work_hours" <@ ARRAY['full_time', 'part_time']` | Только известные объёмы работы (`WORK_HOURS`). |
| CHECK `vacancies_contract_types_check` | `"contract_types" <@ ARRAY['employee', 'contractor', 'freelance', 'temporary']` | Только известные формы найма (`CONTRACT_TYPES`). |
| CHECK `vacancies_salary_period_check` | `"salary_period" IN ('hour', 'day', 'week', 'month', 'year')` | Только известные периоды вилки (`SALARY_PERIODS`). |
| CHECK `vacancies_salary_source_check` | `"salary_source" IN ('provider', 'text')` | Только известные источники вилки (`SALARY_SOURCES`). |
| CHECK `vacancies_experience_years_min_check` | `"experience_years_min" BETWEEN 0 AND 30` | Больше 30 лет опыта — ошибка разбора. |
| CHECK `vacancies_languages_check` | `jsonb_typeof("languages") = 'array'` | Языки — массив JSON. |
| CHECK `vacancies_duplicate_of_id_check` | `"duplicate_of_id" <> "id"` | Вакансия не дубль самой себя. |
| INDEX `vacancies_search_vector_index` | `GIN (search_vector)` | Полнотекстовый поиск (GIN). |
| INDEX `vacancies_feed_index` | `(posted_at) WHERE "duplicate_of_id" IS NULL AND "closed_at" IS NULL` | Лента открытых оригиналов по дате публикации. |
| INDEX `vacancies_salary_month_min_usd_index` | `(salary_month_min_usd)` | Фильтр и сортировка по нижней границе зарплаты. |
| INDEX `vacancies_salary_month_max_usd_index` | `(salary_month_max_usd)` | Фильтр и сортировка по верхней границе зарплаты. |
| INDEX `vacancies_fingerprint_index` | `(fingerprint)` | Кандидаты в дубли. |
| INDEX `vacancies_duplicate_of_id_index` | `(duplicate_of_id) WHERE "duplicate_of_id" IS NOT NULL` | Дубли оригинала и `SET NULL` при удалении оригинала. |
| INDEX `vacancies_company_id_index` | `(company_id)` | Вакансии компании и проверка `RESTRICT` при удалении компании. |
| INDEX `vacancies_occupation_id_index` | `(occupation_id)` | Фильтр по профессии. |
| INDEX `vacancies_source_index` | `(source)` | Фильтр по виду источника. |

### vacancy_skills

Навык вакансии: как в тексте и, если узнан, ссылка на справочник `skills`. Пишет разбор вакансии в порядке ответа модели; `skill_id` пока NULL.

Тип строки — `VacancySkill`, новой строки для вставки — `NewVacancySkill` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `vacancy_id` **PK, FK** | `uuid` | NOT NULL |  | Вакансия; навыки удаляются вместе с ней. → `vacancies.id`, `ON DELETE CASCADE`. |
| `position` **PK** | `smallint` | NOT NULL |  | Порядок навыка в вакансии, с 0. |
| `raw` | `text` | NOT NULL |  | Навык словами текста. |
| `required` | `boolean` | NOT NULL |  | `true` — обязателен, `false` — «будет плюсом». |
| `skill_id` **FK** | `uuid` | NULL |  | Навык справочника; NULL — не узнан, поэтому удалённый из справочника навык снова становится неузнанным. → `skills.id`, `ON DELETE SET NULL`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| INDEX `vacancy_skills_skill_id_index` | `(skill_id) WHERE "skill_id" IS NOT NULL` | Вакансии с навыком и `SET NULL` при удалении навыка. |

### vacancy_locations

Место вакансии, сведённое к гео-справочнику: регион, страна или город вместе со страной. Нераспознанное место хранится только текстом; «откуда угодно» строкой не хранится, а ставит `vacancies.is_remote_from_anywhere`.

Тип строки — `VacancyLocation`, новой строки для вставки — `NewVacancyLocation` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `vacancy_id` **PK, FK** | `uuid` | NOT NULL |  | Вакансия; места удаляются вместе с ней. → `vacancies.id`, `ON DELETE CASCADE`. |
| `position` **PK** | `smallint` | NOT NULL |  | Номер места в списке мест, который вернула модель, с 0. |
| `role` | `text` | NOT NULL |  | `office` — где офис, `hiring` — откуда можно работать удалённо. |
| `resolution` | `text` | NOT NULL |  | Итог разбора места: `resolved`, `partial` (распознано менее точное поле, например страна без города), `not_found`, `ambiguous`. |
| `region_code` **FK** | `text` | NULL |  | Регион, если место — регион найма. → `geo_regions.code`, `ON DELETE RESTRICT`. |
| `country_code` **FK** | `char(2)` | NULL |  | Страна места; у города — страна города. → `geo_countries.code`, `ON DELETE RESTRICT`. → `geo_cities (id, country_code)` по (`city_id`, `country_code`), `ON DELETE RESTRICT`. |
| `city_id` **FK** | `integer` | NULL |  | Город; ссылается на `geo_cities` вместе с `country_code`, поэтому страна места совпадает со страной города. → `geo_cities (id, country_code)` по (`city_id`, `country_code`), `ON DELETE RESTRICT`. |
| `raw` | `text` | NOT NULL |  | Место словами текста: «Berlin (hybrid)». |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `vacancy_locations_role_check` | `"role" IN ('office', 'hiring')` | Только известные роли места (`VACANCY_LOCATION_ROLES`). |
| CHECK `vacancy_locations_resolution_check` | `"resolution" IN ('resolved', 'partial', 'not_found', 'ambiguous')` | Только известные итоги разбора (`VACANCY_LOCATION_RESOLUTIONS`). |
| CHECK `vacancy_locations_region_exclusive_check` | `"region_code" IS NULL OR ("country_code" IS NULL AND "city_id" IS NULL)` | Регион исключает страну и город. |
| CHECK `vacancy_locations_city_country_check` | `"city_id" IS NULL OR "country_code" IS NOT NULL` | У города есть страна. |
| CHECK `vacancy_locations_unresolved_check` | `("resolution" IN ('not_found', 'ambiguous')) = (num_nonnulls("region_code", "country_code", "city_id") = 0)` | У нераспознанного места нет ссылок, у распознанного есть хотя бы одна. |
| CHECK `vacancy_locations_raw_check` | `"raw" <> ''` | Текст места не пустой. |
| INDEX `vacancy_locations_country_code_index` | `(country_code) WHERE "country_code" IS NOT NULL` | Фильтр вакансий по стране и проверка ссылки при удалении страны. |
| INDEX `vacancy_locations_region_code_index` | `(region_code) WHERE "region_code" IS NOT NULL` | Фильтр вакансий по региону и проверка ссылки при удалении региона. |
| INDEX `vacancy_locations_city_id_index` | `(city_id) WHERE "city_id" IS NOT NULL` | Фильтр вакансий по городу и проверка ссылки при удалении города. |

### companies

Компания-работодатель: владелец досок и компания вакансий.

Тип строки — `Company`, новой строки для вставки — `NewCompany` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id компании. |
| `name` | `text` | NOT NULL |  | Название для людей. |
| `created_at` | `timestamptz` | NOT NULL | `now()` | Когда компанию добавили. |
| `updated_at` | `timestamptz` | NOT NULL | `now()` | Когда строку меняли последний раз. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `companies_name_check` | `"name" <> ''` | Название не пустое. |

### occupations

Узел дерева профессий: домен, направление или конкретная профессия. Корень один — `root`, он же «отнести некуда».

Тип строки — `Occupation`, новой строки для вставки — `NewOccupation` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `text` | NOT NULL |  | Slug узла: `frontend`. |
| `parent_id` **FK** | `text` | NULL |  | Родитель узла. NULL только у `root`; узлы архивируются, а не удаляются. → `occupations.id`, `ON DELETE RESTRICT`. |
| `name` | `text` | NOT NULL |  | Название для людей. |
| `description` | `text` | NOT NULL |  | Определение узла для модели: часть промпта разбора вакансии. |
| `archived_at` | `timestamptz` | NULL |  | Когда узел архивирован. Архивный узел не предлагается модели. |
| `created_at` | `timestamptz` | NOT NULL | `now()` | Когда узел добавили. |
| `updated_at` | `timestamptz` | NOT NULL | `now()` | Когда строку меняли последний раз. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `occupations_id_check` | `"id" ~ '^[a-z][a-z0-9_]*$'` | Slug: латинская строчная буква, затем строчные буквы, цифры и `_`. |
| CHECK `occupations_single_root_check` | `("parent_id" IS NULL) = ("id" = 'root')` | Корень один, и это `root`. |
| INDEX `occupations_parent_id_index` | `(parent_id) WHERE "parent_id" IS NOT NULL` | Дети узла и проверка ссылки при удалении родителя. |

### skills

Справочник навыков, на который ссылаются навыки вакансий.

Тип строки — `Skill`, новой строки для вставки — `NewSkill` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id навыка. |
| `slug` | `text` | NOT NULL |  | Ключ навыка: `react`, `postgresql`. |
| `name` | `text` | NOT NULL |  | Название для людей: «React». |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE `skills_slug_unique` | `(slug)` | Один навык — один ключ. |

### currency_rates

Курс валюты к доллару на день: по нему считаются `vacancies.salary_month_min_usd` и `salary_month_max_usd`.

Тип строки — `CurrencyRate`, новой строки для вставки — `NewCurrencyRate` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `date` **PK** | `date` | NOT NULL |  | День курса. |
| `currency` **PK** | `text` | NOT NULL |  | Трёхбуквенный код валюты заглавными: ISO 4217, но проходят и трёхбуквенные тикеры криптовалют из API курсов. |
| `usd_rate` | `numeric` | NOT NULL |  | Сколько USD стоит единица валюты. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `currency_rates_currency_check` | `"currency" ~ '^[A-Z]{3}$'` | Код валюты — три заглавные латинские буквы. |
| CHECK `currency_rates_usd_rate_check` | `"usd_rate" > 0` | Курс положительный. |

### geo_countries

Страна гео-справочника: строка `countryInfo` GeoNames. Пишет только миграция `geo:build`.

Тип строки — `GeoCountry`, новой строки для вставки — `NewGeoCountry` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `code` **PK** | `char(2)` | NOT NULL |  | Код страны ISO 3166-1 alpha-2: `DE`. |
| `iso3` | `char(3)` | NOT NULL |  | Код страны ISO 3166-1 alpha-3: `DEU`. |
| `geoname_id` | `integer` | NOT NULL |  | Id страны в GeoNames. |
| `continent` | `char(2)` | NOT NULL |  | Код континента GeoNames: `EU`, `AS`. |
| `name_en` | `text` | NOT NULL |  | Название на английском из `Intl.DisplayNames`. |
| `name_ru` | `text` | NOT NULL |  | Название на русском из `Intl.DisplayNames`. |
| `population` | `bigint` | NOT NULL |  | Население по GeoNames. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE `geo_countries_iso3_unique` | `(iso3)` | Код alpha-3 у одной страны. |
| UNIQUE `geo_countries_geoname_id_unique` | `(geoname_id)` | Id GeoNames у одной страны. |
| CHECK `geo_countries_code_check` | `"code" ~ '^[A-Z]{2}$'` | Код — две заглавные латинские буквы. |

### geo_regions

Регион найма из нескольких стран: «ЕС», «DACH». Задаёт `packages/geo/src/regions.ts`.

Тип строки — `GeoRegion`, новой строки для вставки — `NewGeoRegion` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `code` **PK** | `text` | NOT NULL |  | Код региона: `eu`, `dach`. |
| `name_en` | `text` | NOT NULL |  | Название на английском. |
| `name_ru` | `text` | NOT NULL |  | Название на русском. |
| `description` | `text` | NOT NULL |  | Одна-две фразы о том, что считается регионом; показывает гео-админка. |
| `archived_at` | `timestamptz` | NULL |  | Когда регион пропал из `regions.ts`. Регион не удаляется, а архивируется: ссылки на него не начинают указывать на другое. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `geo_regions_code_check` | `"code" ~ '^[a-z][a-z_]*$'` | Код — строчные латинские буквы и `_`, первой идёт буква. |

### geo_region_countries

Страна в составе региона найма.

Тип строки — `GeoRegionCountry`, новой строки для вставки — `NewGeoRegionCountry` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `region_code` **PK, FK** | `text` | NOT NULL |  | Регион; удаление региона удаляет его состав. → `geo_regions.code`, `ON DELETE CASCADE`. |
| `country_code` **PK, FK** | `char(2)` | NOT NULL |  | Страна региона. → `geo_countries.code`, `ON DELETE RESTRICT`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| INDEX `geo_region_countries_country_code_index` | `(country_code)` | Регионы страны и проверка ссылки при удалении страны. |

### geo_cities

Город гео-справочника: строка `cities15000` GeoNames (от 15 000 жителей или столица).

Тип строки — `GeoCity`, новой строки для вставки — `NewGeoCity` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `integer` | NOT NULL |  | Id города в GeoNames. |
| `country_code` **FK** | `char(2)` | NOT NULL |  | Страна города. → `geo_countries.code`, `ON DELETE RESTRICT`. |
| `admin1_code` | `text` | NULL |  | Код административной единицы первого уровня в GeoNames. |
| `name` | `text` | NOT NULL |  | Название из GeoNames, обычно на местном языке в латинице. |
| `name_en` | `text` | NULL |  | Название на английском для показа; NULL, если совпадает с `name` или его нет. |
| `name_ru` | `text` | NULL |  | Название на русском для показа; NULL, если его нет. |
| `lat` | `float8` | NOT NULL |  | Широта. |
| `lng` | `float8` | NOT NULL |  | Долгота. |
| `population` | `integer` | NOT NULL |  | Население по GeoNames. |
| `timezone` | `text` | NOT NULL |  | Часовой пояс IANA: `Europe/Berlin`. |
| `archived_at` | `timestamptz` | NULL |  | Когда город пропал из GeoNames. Город не удаляется, а архивируется: id остаётся за ним. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE `geo_cities_id_country_code_unique` | `(id, country_code)` | Цель составной ссылки `vacancy_locations (city_id, country_code)`: страна места совпадает со страной города. |
| CHECK `geo_cities_population_check` | `"population" >= 0` | Население не отрицательное. |
| INDEX `geo_cities_country_code_population_index` | `(country_code, population DESC) WHERE "archived_at" IS NULL` | Неархивные города страны по убыванию населения: выбор города при разборе и автодополнение. |

### geo_aliases

Написание места, по которому его узнают в тексте: «Питер», «UK», «EU». Ссылается ровно на одно место — страну, регион или город.

Тип строки — `GeoAlias`, новой строки для вставки — `NewGeoAlias` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `integer` | NOT NULL | GENERATED ALWAYS AS IDENTITY | Id названия. |
| `normalized` | `text` | NOT NULL |  | Название после `normalizeName` из `@job-market/geo`; с ним сравнивают разбор и поиск. |
| `alias` | `text` | NOT NULL |  | Название как в источнике. |
| `lang` | `text` | NULL |  | Язык названия: `ru`, `en`, `abbr` или язык страны; NULL — основное название места или его код. |
| `source` | `text` | NOT NULL |  | Откуда название: `geonames` — дамп GeoNames, `manual` — ручные названия и регионы. |
| `country_code` **FK** | `char(2)` | NULL |  | Страна, если название — страны. → `geo_countries.code`, `ON DELETE RESTRICT`. |
| `region_code` **FK** | `text` | NULL |  | Регион, если название — региона; удаление региона удаляет его названия. → `geo_regions.code`, `ON DELETE CASCADE`. |
| `city_id` **FK** | `integer` | NULL |  | Город, если название — города. → `geo_cities.id`, `ON DELETE RESTRICT`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE `geo_aliases_source_normalized_place_unique` | `(source, normalized, country_code, region_code, city_id) NULLS NOT DISTINCT` | Одно название места из одного источника — одна строка; `NULLS NOT DISTINCT`, потому что два из трёх столбцов места всегда NULL. |
| CHECK `geo_aliases_one_place_check` | `num_nonnulls("country_code", "region_code", "city_id") = 1` | Название ссылается ровно на одно место. |
| CHECK `geo_aliases_source_check` | `"source" IN ('geonames', 'manual')` | Только известные источники (`GEO_ALIAS_SOURCES`). |
| CHECK `geo_aliases_region_manual_check` | `"source" = 'manual' OR "region_code" IS NULL` | Названия регионов только ручные: регионов в GeoNames нет. |
| INDEX `geo_aliases_normalized_index` | `(normalized)` | Точный поиск по названию при разборе. |
| INDEX `geo_aliases_normalized_trgm_index` | `GIN (normalized gin_trgm_ops)` | Поиск по началу названия (`LIKE`) в автодополнении. |

## Схема `api_boards`

### api_boards.boards

Доска вакансий одной компании у провайдера с открытым API (Greenhouse, Ashby) и расписание её опроса.

Тип строки — `Board`, новой строки для вставки — `NewBoard` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id доски. |
| `provider` | `text` | NOT NULL |  | Провайдер API доски: `greenhouse` или `ashby`. |
| `url` | `text` | NOT NULL |  | Публичный адрес доски, как в браузере: `https://boards.greenhouse.io/airbnb`. Хранится нормализованным: нижний регистр, без завершающего `/`, query и fragment; адрес запроса к API строит провайдер из него. |
| `name` | `text` | NOT NULL |  | Название доски для людей; идёт в `vacancies.source_name`. |
| `company_id` **FK** | `uuid` | NOT NULL |  | Компания доски: все вакансии доски — её. → `companies.id`, `ON DELETE RESTRICT`. |
| `enabled` | `boolean` | NOT NULL | `true` | Опрашивать ли доску. Доску с вакансиями не удаляют, а выключают. |
| `interval_minutes` | `integer` | NOT NULL | `1440` | Через сколько минут после конца удачного опроса доску опросить снова. |
| `next_run_at` | `timestamptz` | NOT NULL | `now()` | Не раньше какого момента опрос. Крон, ставя доску в очередь опроса, сдвигает его на 1 час вперёд — срок, за который опрос должен прийти, поэтому параллельный запуск ту же доску не возьмёт, а доску, чей опрос не дошёл до итога, через час возьмёт снова; окончательное значение ставит итог опроса: удача — конец опроса + `interval_minutes`, сбой — конец опроса + пауза от 30 минут, вдвое больше на каждый сбой подряд, не больше суток. |
| `last_fetched_at` | `timestamptz` | NULL |  | Конец последнего опроса с итогом `ok` или `failed`. |
| `last_success_at` | `timestamptz` | NULL |  | Конец последнего удачного опроса. |
| `consecutive_failures` | `integer` | NOT NULL | `0` | Сколько опросов подряд закончились итогом `failed`; удачный опрос сбрасывает в 0. |
| `last_error` | `text` | NULL |  | Ошибка последнего опроса, если его итог `failed`; удачный опрос очищает. |
| `created_at` | `timestamptz` | NOT NULL | `now()` | Когда доску добавили. |
| `updated_at` | `timestamptz` | NOT NULL | `now()` | Когда строку меняли последний раз. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE `boards_url_unique` | `(url)` | Одна доска — одна строка. |
| CHECK `boards_url_check` | `"url" = lower("url") AND "url" !~ '[?#]' AND "url" !~ '/$'` | Адрес нормализован, поэтому `UNIQUE` ловит одну доску, записанную по-разному. |
| CHECK `boards_provider_check` | `"provider" IN ('greenhouse', 'ashby')` | Только известные провайдеры (`BOARD_PROVIDERS`). |
| CHECK `boards_interval_minutes_check` | `"interval_minutes" >= 15` | Опрашивать чаще раза в 15 минут нельзя. |
| CHECK `boards_consecutive_failures_check` | `"consecutive_failures" >= 0` | Счётчик сбоев не отрицательный. |
| INDEX `boards_next_run_at_index` | `(next_run_at) WHERE "enabled"` | Поиск включённых досок, которые пора опросить. |

### api_boards.board_polls

История опросов досок: строка на каждый опрос с итогом `ok` или `failed`. Не чистится.

Тип строки — `BoardPoll`, новой строки для вставки — `NewBoardPoll` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id опроса. |
| `board_id` **FK** | `uuid` | NOT NULL |  | Опрошенная доска. → `api_boards.boards.id`, `ON DELETE RESTRICT`. |
| `status` | `text` | NOT NULL |  | Итог опроса: `ok` или `failed`. |
| `started_at` | `timestamptz` | NOT NULL |  | Начало опроса. |
| `finished_at` | `timestamptz` | NOT NULL |  | Конец опроса. |
| `fetched` | `integer` | NULL |  | Сколько вакансий отдала доска; NULL при `failed`. |
| `inserted` | `integer` | NULL |  | Сколько строк `provider_vacancies` добавлено; NULL при `failed`. |
| `changed` | `integer` | NULL |  | Сколько строк `provider_vacancies` изменилось; NULL при `failed`. |
| `closed` | `integer` | NULL |  | Сколько строк `provider_vacancies` закрыто; NULL при `failed`. |
| `queued` | `integer` | NULL |  | Сколько строк ушло в очередь разбора; NULL при `failed`. |
| `error` | `text` | NULL |  | Текст ошибки; есть ровно у `failed`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `board_polls_status_check` | `"status" IN ('ok', 'failed')` | Только известные итоги (`BOARD_POLL_STATUSES`). |
| CHECK `board_polls_error_check` | `("status" = 'failed') = ("error" IS NOT NULL)` | Ошибка есть ровно у упавшего опроса. |
| CHECK `board_polls_counts_check` | `num_nonnulls("fetched", "inserted", "changed", "closed", "queued") = CASE "status" WHEN 'ok' THEN 5 ELSE 0 END` | Числа есть все у `ok` и ни одного у `failed`. |
| INDEX `board_polls_board_id_started_at_index` | `(board_id, started_at DESC)` | Последние опросы доски. |

### api_boards.provider_vacancies

Вакансия с доски, как её отдал API провайдера, и статус её разбора в `vacancies`.

Тип строки — `ProviderVacancy`, новой строки для вставки — `NewProviderVacancy` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id строки. |
| `board_id` **FK** | `uuid` | NOT NULL |  | Доска, с которой пришла вакансия. → `api_boards.boards.id`, `ON DELETE RESTRICT`. |
| `external_id` | `text` | NOT NULL |  | Id вакансии у провайдера. |
| `url` | `text` | NOT NULL |  | Ссылка на вакансию у провайдера. |
| `title` | `text` | NOT NULL |  | Название как в API. |
| `locations` | `text[]` | NOT NULL | `'{}'::text[]` | Места как в API, все: `offices[]` Greenhouse, основное и `secondaryLocations` Ashby. |
| `workplace` | `text` | NULL |  | Формат работы `remote`, `hybrid` или `onsite`, если API отдаёт его готовым (`workplaceType` Ashby). |
| `salary_min` | `numeric` | NULL |  | Нижняя граница вилки, если API отдаёт её готовой. |
| `salary_max` | `numeric` | NULL |  | Верхняя граница вилки, если API отдаёт её готовой. |
| `salary_currency` | `text` | NULL |  | Валюта вилки как её отдал API (`currencyCode` Ashby), формат не проверяется. |
| `salary_period` | `text` | NULL |  | Период вилки из API: `hour`, `day`, `week`, `month`, `year`; переходит в `vacancies.salary_period` без перевода. |
| `content` | `text` | NOT NULL |  | Описание вакансии в Markdown. |
| `published_at` | `timestamptz` | NOT NULL |  | Первая публикация у провайдера; идёт в `vacancies.posted_at`. |
| `expires_at` | `timestamptz` | NULL |  | Срок приёма откликов, если провайдер его даёт; идёт в `vacancies.expires_at`. |
| `raw` | `jsonb` | NOT NULL |  | Ответ API по вакансии как есть: переразбор без запроса к провайдеру. Обновляется на каждом опросе. |
| `content_hash` | `text` | NOT NULL |  | SHA-256 полей вакансии, кроме `external_id` и `raw`: другой хеш — вакансия у провайдера изменилась. |
| `closed_at` | `timestamptz` | NULL |  | Когда вакансия пропала с доски; NULL — открыта. Ставит опрос, когда вакансии нет в полном списке доски, и снимает, когда она вернулась. |
| `vacancy_id` **FK** | `uuid` | NULL |  | Вакансия, созданная разбором этой строки; переразбор обновляет её же. NULL — строка ещё ни разу не разобрана или вакансию удалили; у строки `pending` или `failed` ссылка остаётся на последнюю удачную версию. → `vacancies.id`, `ON DELETE SET NULL`. |
| `status` | `text` | NOT NULL | `'pending'` | Где строка в разборе: `pending`, `done` или `failed`. Опрос с другим `content_hash` возвращает строку в `pending`. |
| `attempts` | `integer` | NOT NULL | `0` | Сколько раз разбор строки заканчивался, удачно или нет. |
| `processed_at` | `timestamptz` | NULL |  | Когда последний разбор закончился, с любым итогом. |
| `last_error` | `text` | NULL |  | Ошибка разбора; есть ровно у строки в статусе `failed`. |
| `created_at` | `timestamptz` | NOT NULL | `now()` | Когда строку впервые записал опрос. |
| `updated_at` | `timestamptz` | NOT NULL | `now()` | Когда строку меняли последний раз. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE `provider_vacancies_vacancy_id_unique` | `(vacancy_id)` | У вакансии один источник; индекс служит и выборке строки по вакансии. |
| UNIQUE `provider_vacancies_board_id_external_id_unique` | `(board_id, external_id)` | Одна вакансия доски — одна строка; по этому ключу опрос обновляет строку. |
| CHECK `provider_vacancies_status_check` | `"status" IN ('pending', 'done', 'failed')` | Только известные статусы (`PROVIDER_VACANCY_STATUSES`). |
| CHECK `provider_vacancies_workplace_check` | `"workplace" IN ('remote', 'hybrid', 'onsite')` | Только известные форматы работы (`WORKPLACES`). |
| CHECK `provider_vacancies_salary_period_check` | `"salary_period" IN ('hour', 'day', 'week', 'month', 'year')` | Только известные периоды вилки (`SALARY_PERIODS`). |
| CHECK `provider_vacancies_last_error_check` | `("status" = 'failed') = ("last_error" IS NOT NULL)` | Ошибка есть ровно у упавшего разбора. |
| INDEX `provider_vacancies_pending_index` | `(board_id) WHERE "status" = 'pending'` | Неразобранные строки доски. |
| INDEX `provider_vacancies_open_index` | `(board_id) WHERE "closed_at" IS NULL` | Открытые вакансии доски. |

## Схема `evals`

### evals.configs

Конфиг агента для эвалов: модель, промпт исполнителя, инструменты, AGENTS.md, skills и свои файлы рабочей копии. Правится на странице `/evals/configs`; прогон берёт копию на момент запуска.

Тип строки — `EvalConfig`, новой строки для вставки — `NewEvalConfig` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `name` **PK** | `text` | NOT NULL |  | Имя конфига: латиница в нижнем регистре, цифры и дефис. По нему конфиг виден в прогонах. |
| `description` | `text` | NOT NULL | `''` | Что проверяет конфиг, своими словами, сколько угодно длинно. |
| `settings` | `jsonb` | NOT NULL |  | Настройки в формате JSON: `model`, `effort`, `prompt`, `append_system_prompt`, `agents_md_root`, `agents_md_packages`, `skills`, `skills_disabled`, `files`, `allowed_tools`, `disallowed_tools`. Форма — `EvalConfigSettings` из `@job-market/agent-evals`, её же читает `evals/src/config.ts`. |
| `based_on` | `text` | NULL |  | Из какого конфига сделана копия; для сравнения на странице конфига. |
| `created_at` | `timestamptz` | NOT NULL | `now()` | Когда конфиг создан. |
| `updated_at` | `timestamptz` | NOT NULL | `now()` | Когда конфиг меняли последний раз. |
| `archived_at` | `timestamptz` | NULL |  | Когда конфиг убрали из списков. Прогоны со старыми копиями остаются. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `configs_name_check` | `"name" ~ '^[a-z0-9][a-z0-9-]{0,62}$'` | Имя годится для пути `refs/evals/<прогон>/<задача>/<конфиг>` и для адреса страницы. |

### evals.runs

Прогон эвалов: какие задачи, какие конфиги (копии на момент запуска) и сколько повторов. Создаёт страница `/evals/new`, дальше статус ведёт workflow Evals.

Тип строки — `EvalRun`, новой строки для вставки — `NewEvalRun` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `integer` | NOT NULL | GENERATED ALWAYS AS IDENTITY | Номер прогона; он же id прогона в `refs/evals/<id>`. |
| `goal` | `text` | NOT NULL | `''` | Что проверяем этим прогоном, своими словами. |
| `status` | `text` | NOT NULL | `'queued'` | `queued` — создан и ждёт workflow, `running` — workflow взял, `finished` — все попытки дошли до конца, `failed` — workflow не смог начать. |
| `tasks` | `text[]` | NOT NULL |  | Задачи из `evals/tasks` (номера PR). |
| `repeats` | `integer` | NOT NULL |  | Повторов на каждое сочетание задача × конфиг. |
| `configs` | `jsonb` | NOT NULL |  | Копии конфигов на момент запуска: массив `{ name, description, settings }`. Поздняя правка конфига прогон не меняет. |
| `baseline_config` | `text` | NULL |  | Конфиг, с которым сравниваются остальные на странице прогона. |
| `github_run_url` | `text` | NULL |  | Запуск workflow Evals в GitHub Actions. |
| `error` | `text` | NULL |  | Почему прогон не начался или прервался. |
| `created_at` | `timestamptz` | NOT NULL | `now()` | Когда прогон создан. |
| `started_at` | `timestamptz` | NULL |  | Когда workflow взял прогон. |
| `finished_at` | `timestamptz` | NULL |  | Когда workflow закончил прогон. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK `runs_status_check` | `"status" IN ('queued', 'running', 'finished', 'failed')` | Только известные статусы (`EVAL_RUN_STATUSES`). |
| CHECK `runs_repeats_check` | `"repeats" BETWEEN 1 AND 10` | Повторов от 1 до 10. |
| INDEX `runs_status_index` | `(status)` | Поиск идущих прогонов: одновременно идёт только один. |

### evals.run_tasks

Задача прогона, как её видел workflow: текст для агента и файлы эталона. Пишет шаг plan workflow Evals.

Тип строки — `EvalRunTask`, новой строки для вставки — `NewEvalRunTask` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `run_id` **PK, FK** | `integer` | NOT NULL |  | Прогон. → `evals.runs.id`, `ON DELETE CASCADE`. |
| `task` **PK** | `text` | NOT NULL |  | Задача (номер PR эталона). |
| `issue` | `integer` | NOT NULL |  | Номер issue задачи. |
| `title` | `text` | NOT NULL |  | Заголовок задачи. |
| `instruction` | `text` | NOT NULL |  | Текст задачи, который получил агент. |
| `base_sha` | `text` | NOT NULL |  | Коммит, от которого агент начинал. |
| `reference_sha` | `text` | NOT NULL |  | Коммит эталона: код сразу после мержа PR задачи. |
| `reference_files` | `jsonb` | NOT NULL |  | Файлы, которые поменял эталон: массив `{ path, before, after, skipped }` с полным текстом до и после. По ним строится дифф с эталоном. |

### evals.trials

Попытка: одна задача × один конфиг × один повтор. Workflow создаёт её в очереди, отмечает начало и пишет результат сразу после конца.

Тип строки — `EvalTrial`, новой строки для вставки — `NewEvalTrial` (`@job-market/database`).

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `integer` | NOT NULL | GENERATED ALWAYS AS IDENTITY | Id попытки; по нему адрес страницы попытки. |
| `run_id` **FK** | `integer` | NOT NULL |  | Прогон. → `evals.runs.id`, `ON DELETE CASCADE`. |
| `task` | `text` | NOT NULL |  | Задача. |
| `config` | `text` | NOT NULL |  | Имя конфига из копий прогона. |
| `repeat` | `integer` | NOT NULL |  | Номер повтора с 1. |
| `status` | `text` | NOT NULL | `'queued'` | `queued` — ждёт, `running` — агент работает, `done` — есть итог. |
| `verdict` | `text` | NULL |  | `passed` — зачтена, `failed` — не зачтена, `error` — не дошла до оценки не по вине агента; есть только у `done`. |
| `result` | `jsonb` | NULL |  | Итог в формате `evals/.../result.json`: тесты, проверки, ответы судьи, цена, пометки. |
| `files` | `jsonb` | NULL |  | Файлы, которые поменял агент: массив `{ path, before, after, skipped }` с полным текстом до и после. |
| `log` | `jsonb` | NULL |  | Сжатый лог агента: массив `{ kind, title, text }`. |
| `outputs` | `jsonb` | NULL |  | Тексты для просмотра: промпт агента, вывод тестов и проверок. |
| `job_url` | `text` | NULL |  | Задание попытки в GitHub Actions. |
| `started_at` | `timestamptz` | NULL |  | Когда агент начал. |
| `finished_at` | `timestamptz` | NULL |  | Когда записан итог. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE `trials_run_id_task_config_repeat_unique` | `(run_id, task, config, repeat)` | Сочетание в прогоне одно. |
| CHECK `trials_status_check` | `"status" IN ('queued', 'running', 'done')` | Только известные статусы (`EVAL_TRIAL_STATUSES`). |
| CHECK `trials_verdict_check` | `"verdict" IS NULL OR "verdict" IN ('passed', 'failed', 'error')` | Только известные итоги (`EVAL_VERDICTS`). |
| CHECK `trials_verdict_when_done_check` | `("status" = 'done') = ("verdict" IS NOT NULL)` | Итог есть ровно у законченной попытки. |
