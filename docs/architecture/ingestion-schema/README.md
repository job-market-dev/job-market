# Схема базы: три домена и общая вакансия

Данные о вакансиях собирают три независимых домена: Telegram, LinkedIn и API. Каждый хранит свои
источники, сырые элементы и состояние их разбора. Все три пишут в общее ядро: таблицу `vacancies`,
места вакансий и справочники компаний, профессий и гео.

## ER-схема

@diagram er.mmd

Каждый домен заканчивается сырым элементом: сообщением, постом или вакансией API. Только он связан
с ядром. Каждая роль из элемента — строка `vacancies`.

## Словарь данных

Общие группы столбцов:

- **Статус разбора** — `status`, `attempts`, `claimed_at`, `processed_at`, `last_error`.
- **Расписание** — `enabled`, `interval_minutes`, `next_run_at`, `last_success_at`,
  `consecutive_failures`, `last_error`.

### Telegram

| Таблица | Ключ | Столбцы | Что хранит |
| --- | --- | --- | --- |
| `telegram_channels` | `username` | `title`, `brand`, расписание, курсор `last_message_id`, `pass_top_id`, `resume_before_id` | открытый канал и докуда он прочитан |
| `telegram_messages` | `id`, UNIQUE `(channel, message_id)` | `url`, `text`, `posted_at`, `content_hash`, статус разбора, `not_vacancy_reason`, `note`, `duplicate_of_id` | сообщение канала; автор сообщения — сам канал |
| `telegram_message_links` | `(message_id, position)` | `url`, `target_url`, `host`, `status`, `reader`, `error` | ссылка из текста сообщения и итог её чтения |

### LinkedIn

| Таблица | Ключ | Столбцы | Что хранит |
| --- | --- | --- | --- |
| `linkedin_searches` | `id` | `name`, `queries`, `max_posts`, `posted_limit`, `sort_by`, расписание, курсор `apify_run_id` | поисковый запрос постов |
| `linkedin_authors` | `profile_path` | `kind`, `name`, `url`, `headline` | человек или компания, `in/jane` или `company/acme` |
| `linkedin_posts` | `post_id` | `search_id`, `author_path`, `url`, `text`, `posted_at`, `content_hash`, статус разбора, `not_vacancy_reason`, `note`, `duplicate_of_id` | пост; `search_id` — поиск, который нашёл его первым |
| `linkedin_post_links` | `(post_id, position)` | как у Telegram | ссылка из текста поста и итог её чтения |

### API

| Таблица | Ключ | Столбцы | Что хранит |
| --- | --- | --- | --- |
| `api_boards` | `id`, UNIQUE `(provider, board_token)` | `provider`, `company_id`, расписание, курсор `published_after` | доска вакансий компании у провайдера (Greenhouse и др.) |
| `api_jobs` | `id`, UNIQUE `(board_id, external_id)` | `url`, `title`, `location_raw`, `content`, `published_at`, `raw`, статус разбора, `closed_at` | вакансия доски; `raw` — ответ API как есть |

### Общее ядро

| Таблица | Ключ | Столбцы | Что хранит |
| --- | --- | --- | --- |
| `vacancies` | `id` | `origin`; ровно один из `telegram_message_id`, `linkedin_post_id`, `api_job_id` + `position`; снимок для показа `source_url`, `posted_at`, `source_name`, `author_name`, `author_url`; поля экстрактора; `company_id`, `occupation_id`, `duplicate_of_id` | одна роль из элемента домена; дубль ссылается на оригинал |
| `vacancy_locations` | `(vacancy_id, position)` | `role`, `resolution`, `region_code`, `country_code`, `city_id`, `raw` | место вакансии, сведённое к гео-справочнику |
| `ingest_runs` | `id` | `origin`, `source_key`, `status`, `inserted`, `error`, `started_at`, `finished_at` | история опросов источников всех доменов |
| `companies`, `company_keys` | `id`; `(kind, value)` | `name`; `company_id` | работодатель и ключи, по которым к нему относят вакансии |
| `occupations` | `id` | `parent_id`, `name`, `description`, `archived_at` | дерево профессий |
| `geo_*` | — | — | справочник стран, регионов и городов |
