# Схема базы: три домена и общая вакансия

Статус: предложение, обсуждается (2026-12-08). Кода ещё нет.

Вместо общих `sources` → `publications` с полем `connector` у каждого домена свои таблицы:
`telegram_*`, `linkedin_*`, `api_*`. Они хранят источник, сырой элемент и состояние его разбора
обычными столбцами, без `config`, `cursor` и `payload` в jsonb. Над ними общее ядро: `vacancies`,
места вакансий и справочники (компании, профессии, гео), которые почти не меняются.

Таблиц в части сбора становится больше (12 против 9), но каждая уже и проще. Цена: машина состояний
разбора повторяется в трёх таблицах, а мониторинг собирает события через UNION.

## ER-схема

@diagram er.mmd

Каждый домен заканчивается сырым элементом (сообщение, пост, вакансия API), и только он связан с
ядром. Каждая роль из элемента — строка `vacancies`.

## Словарь данных

Общие группы столбцов:

- **Статус разбора** — `status`, `attempts`, `claimed_at`, `processed_at`, `last_error`.
- **Расписание** — `enabled`, `interval_minutes`, `next_run_at`, `last_success_at`,
  `consecutive_failures`, `last_error`.

### Telegram

| Таблица | Ключ | Главные столбцы | Против текущей схемы |
| --- | --- | --- | --- |
| `telegram_channels` | `username` | `title`, `brand`, расписание, курсор `last_message_id`, `pass_top_id`, `resume_before_id` | вместо `sources` с `connector = open-telegram`; курсор из jsonb стал числами |
| `telegram_messages` | `id`, UNIQUE `(channel, message_id)` | `url`, `text`, `posted_at`, `content_hash`, статус разбора, `not_vacancy_reason`, `note`, `duplicate_of_id` | вместо `publications`; автор не нужен, это сам канал |
| `telegram_message_links` | `(message_id, position)` | `url`, `target_url`, `host`, `status`, `reader`, `error` | вместо `publication_links` |

### LinkedIn

| Таблица | Ключ | Главные столбцы | Против текущей схемы |
| --- | --- | --- | --- |
| `linkedin_searches` | `id` | `name`, `queries`, `max_posts`, `posted_limit`, `sort_by`, расписание, курсор `apify_run_id` | `config` из jsonb стал столбцами с CHECK |
| `linkedin_authors` | `profile_path` | `kind`, `name`, `url`, `headline` | вместо общей `authors` |
| `linkedin_posts` | `post_id` | `search_id`, `author_path`, `url`, `text`, `posted_at`, `content_hash`, статус разбора, `not_vacancy_reason`, `note`, `duplicate_of_id` | вместо `publications` |
| `linkedin_post_links` | `(post_id, position)` | как у Telegram | вместо `publication_links` |

### API (Greenhouse, потом Lever, Ashby и т. п.)

| Таблица | Ключ | Главные столбцы | Против текущей схемы |
| --- | --- | --- | --- |
| `api_boards` | `id`, UNIQUE `(provider, board_token)` | `provider`, `company_id`, расписание, курсор `published_after` | компания доски известна сразу |
| `api_jobs` | `id`, UNIQUE `(board_id, external_id)` | `url`, `title`, `location_raw`, `content`, `published_at`, `raw`, статус разбора, `closed_at` | без классификации, авторов, ссылок и хэша |

### Общее ядро

| Таблица | Ключ | Главные столбцы | Против текущей схемы |
| --- | --- | --- | --- |
| `vacancies` | `id` | `origin`; ровно один из `telegram_message_id`, `linkedin_post_id`, `api_job_id` + `position`; снимок `source_url`, `posted_at`, `source_name`, `author_name`, `author_url`; поля экстрактора; `duplicate_of_id` | вместо `publication_id`; поиск без JOIN; дубли в самой таблице |
| `vacancy_locations` | `(vacancy_id, position)` | без изменений | без изменений |
| `ingest_runs` | `id` | `origin`, `source_key`, `status`, `inserted`, `error`, `started_at`, `finished_at` | вместо `source_runs`; без FK |
| `companies`, `company_keys`, `occupations`, `geo_*` | как сейчас | без изменений | без изменений |

Уходят: `platforms`, `sources`, `authors`, `publications`, `publication_links`, `source_runs`,
`vacancy_duplicates`, `legacy_posts`, `legacy_vacancies`.

## Что проще и что теряем

Проще:

- Каждая таблица описывает одну вещь, без столбцов, которые одному домену не нужны.
- Курсор и настройки проверяет база, а не zod при каждом чтении.
- Пайплайн домена пишет только свои таблицы и `vacancies`, без общего контракта.
- Поиск и карточка вакансии не зависят от доменных таблиц.

Теряем:

- **Одну машину состояний разбора.** Взятие в работу, повтор и `attempts` — для трёх таблиц.
- **Дедуп по тексту между доменами.** Копию поста LinkedIn в Telegram поймает только дедуп
  вакансий, ценой лишнего вызова модели.
- **Единый список публикаций** для дашборда — только через UNION.
- **Актуальность снимка.** Переименованный канал или автор остаётся со старым именем в уже
  сохранённых вакансиях.

## Открытые вопросы

1. Переносим текущие данные или начинаем с пустой базы?
2. Нужен ли фильтр по бренду (GeekJobs) или хватит «Telegram / LinkedIn / API»?
3. Дубли вакансий хранить через `duplicate_of_id` (предлагаю) или отдельной таблицей?
4. Статистика ссылок (`*_links`) ещё нужна?
5. Одна общая `ingest_runs` (предлагаю) или своя в каждом домене?
6. Отмечать закрытые вакансии API через `closed_at`?
7. Снимок автора и источника на вакансии (предлагаю) или JOIN при показе?
