# Схема базы: три домена и общая вакансия

Данные о вакансиях собирают три независимых домена: Telegram, LinkedIn и API. Каждый хранит свои
источники, сырые элементы и состояние их разбора. Все три пишут в общее ядро: таблицу `vacancies`,
места вакансий и справочники компаний, профессий и гео.

## ER-схема

@diagram er.mmd

Каждый домен заканчивается сырым элементом: сообщением, постом или вакансией API. Только он связан
с ядром. Каждая роль из элемента — строка `vacancies`.

## Словарь данных

Для каждой таблицы: что значит одна строка, столбцы в порядке `\d` в psql, затем ограничения и
индексы. Перечисления хранятся как `text` с CHECK, а не `enum`: новое значение не требует смены типа.

Общие группы столбцов повторяются в нескольких таблицах и описаны один раз.

**Расписание источника** — у `telegram_channels`, `linkedin_searches`, `api_boards`:

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | NOT NULL | `true` | Опрашивать ли источник. Источник с элементами не удаляется, а выключается. |
| `interval_minutes` | `integer` | NOT NULL | `1440` | Через сколько минут после опроса опросить снова; CHECK `>= 15`. |
| `next_run_at` | `timestamptz` | NOT NULL | `now()` | Не раньше какого момента опрос. |
| `last_fetched_at` | `timestamptz` | NULL | | Конец последнего опроса, удачного или нет. |
| `last_success_at` | `timestamptz` | NULL | | Конец последнего удачного опроса. |
| `consecutive_failures` | `integer` | NOT NULL | `0` | Сколько опросов подряд упали; CHECK `>= 0`. |
| `last_error` | `text` | NULL | | Ошибка последнего неудачного опроса. |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL | `now()` | Время создания и последнего изменения строки. |

**Статус разбора** — у `telegram_messages`, `linkedin_posts`, `api_jobs`:

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `status` | `text` | NOT NULL | `'pending'` | Где элемент в разборе. Значения своего домена, см. таблицу. |
| `attempts` | `integer` | NOT NULL | `0` | Сколько раз элемент брали в разбор. |
| `claimed_at` | `timestamptz` | NULL | | Когда элемент последний раз взяли в разбор; по нему находят зависшие. |
| `processed_at` | `timestamptz` | NULL | | Когда разбор закончился, с любым итогом. |
| `last_error` | `text` | NULL | | Ошибка последнего неудачного разбора. |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL | `now()` | Время записи и последнего изменения строки. |

Индекс разбора у всех трёх: `(status, claimed_at) WHERE status IN ('pending', 'processing')`.

### Telegram

#### `telegram_channels`

Открытый Telegram-канал, который читается через веб-превью `t.me/s/<канал>`. Одна строка — один
канал.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `username` **PK** | `text` | NOT NULL | | Юзернейм канала без `@`: `forhr`. Не меняется. |
| `title` | `text` | NOT NULL | | Название для людей. |
| `brand` | `text` | NULL | | Бренд, под которым канал знают: `geekjobs` у 14 каналов GeekJobs. NULL — канал сам по себе. |
| `last_message_id` | `integer` | NULL | | Курсор: самый новый прочитанный номер сообщения. NULL — опросов ещё не было. |
| `pass_top_id` | `integer` | NULL | | Незаконченный проход: самый новый номер, с которого он начался. |
| `resume_before_id` | `integer` | NULL | | Незаконченный проход: продолжать с сообщений старше этого номера. |
| расписание | | | | См. «Расписание источника». |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK | `username ~ '^[A-Za-z0-9_]{4,32}$'` | Допустимое имя канала Telegram. |
| CHECK | `(pass_top_id IS NULL) = (resume_before_id IS NULL)` | Незаконченный проход задают оба числа или ни одно. |
| INDEX | `(next_run_at) WHERE enabled` | Поиск каналов, которые пора опросить. |

#### `telegram_messages`

Сообщение канала, включая те, что не вакансии. Записывается один раз; автор — сам канал.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id строки. |
| `channel` **FK** | `text` | NOT NULL | | Канал → `telegram_channels.username`, `ON DELETE RESTRICT`. |
| `message_id` | `integer` | NOT NULL | | Номер сообщения в канале. |
| `url` | `text` | NOT NULL | | `https://t.me/<channel>/<message_id>`. |
| `text` | `text` | NOT NULL | | Текст в Markdown; в конце — разделы с прочитанным по ссылкам LinkedIn. Пустая строка — текста нет. |
| `posted_at` | `timestamptz` | NOT NULL | | Когда опубликовано. |
| `content_hash` | `text` | NOT NULL | | sha256 текста автора без строк рекламы соседних каналов; по нему ищутся копии. |
| статус разбора | | | | См. «Статус разбора». `status`: `pending`, `processing`, `vacancy`, `not_vacancy`, `duplicate`, `failed`. |
| `not_vacancy_reason` | `text` | NULL | | Почему не вакансия: `empty` — нет ни одной буквы, `trash` — текст не о вакансии. |
| `note` | `text` | NULL | | Пояснение к `trash`. |
| `duplicate_of_id` **FK** | `uuid` | NULL | | Оригинал копии с тем же `content_hash` → `telegram_messages.id`, `ON DELETE SET NULL`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE | `(channel, message_id)` | Одно сообщение — одна строка. |
| CHECK | `status IN (…)` | Только значения из списка выше. |
| CHECK | `(status = 'not_vacancy') = (not_vacancy_reason IS NOT NULL)` | Причина есть ровно у «не вакансии». |
| CHECK | `(status = 'duplicate') = (duplicate_of_id IS NOT NULL)` | Оригинал есть ровно у копии. |
| INDEX | `(content_hash)` | Поиск копий. |

#### `telegram_message_links`

Ссылка из текста сообщения и что с ней сделал енричер. Нужна для статистики: какие сайты
встречаются и какие не читаются.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `message_id` **PK, FK** | `uuid` | NOT NULL | | Сообщение → `telegram_messages.id`, `ON DELETE CASCADE`. |
| `position` **PK** | `smallint` | NOT NULL | | Номер ссылки в тексте с 0; CHECK `>= 0`. |
| `url` | `text` | NOT NULL | | Ссылка как в тексте. |
| `target_url` | `text` | NULL | | Куда ведёт короткая ссылка (`lnkd.in`). |
| `host` | `text` | NOT NULL | | Хост `target_url`, а без него — `url`, в нижнем регистре. |
| `status` | `text` | NOT NULL | | `read`, `no_data`, `failed`, `unsupported`, `over_limit`. |
| `reader` | `text` | NULL | | Читатель, который узнал ссылку. |
| `error` | `text` | NULL | | Ошибка чтения; CHECK: есть ровно при `failed`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| INDEX | `(host, status)` | Статистика по сайтам. |

### LinkedIn

#### `linkedin_searches`

Поисковый запрос постов LinkedIn через актор Apify.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id строки. |
| `name` | `text` | NOT NULL | | Название для людей, UNIQUE: «React в Европе». |
| `queries` | `text[]` | NOT NULL | | Поисковые фразы; CHECK: не пусто. |
| `max_posts` | `smallint` | NOT NULL | | Сколько постов брать на фразу за опрос; CHECK `1..100`. |
| `posted_limit` | `text` | NULL | | Возраст постов: `1h`, `24h`, `week`, `month`. NULL — без ограничения. |
| `sort_by` | `text` | NULL | | `relevance` или `date`. |
| `apify_run_id` | `text` | NULL | | Курсор: запуск актора, результаты которого ещё дочитываются. |
| расписание | | | | См. «Расписание источника». |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| INDEX | `(next_run_at) WHERE enabled` | Поиск запросов, которые пора выполнить. |

#### `linkedin_authors`

Человек или компания, написавшие пост. Хранятся последние имя, ссылка и подпись.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `profile_path` **PK** | `text` | NOT NULL | | Путь профиля: `in/jane-doe` или `company/acme`. |
| `kind` | `text` | NOT NULL | | `person` или `company`. |
| `name` | `text` | NOT NULL | | Имя человека или компании. |
| `url` | `text` | NOT NULL | | Ссылка на профиль. |
| `headline` | `text` | NULL | | Подпись в профиле: «Hiring at Acme». |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL | `now()` | Время создания и последнего обновления. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK | `(kind = 'person') = (profile_path LIKE 'in/%')` | Вид автора совпадает с путём профиля. |

#### `linkedin_posts`

Пост LinkedIn, включая те, что не вакансии. Записывается один раз, какой бы поиск его ни нашёл.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `post_id` **PK** | `text` | NOT NULL | | Id поста LinkedIn без префикса. |
| `search_id` **FK** | `uuid` | NOT NULL | | Поиск, нашедший пост первым → `linkedin_searches.id`, `ON DELETE RESTRICT`. |
| `author_path` **FK** | `text` | NULL | | Автор → `linkedin_authors.profile_path`, `ON DELETE RESTRICT`. NULL — автор не известен. |
| `url` | `text` | NOT NULL | | Ссылка на пост. |
| `text` | `text` | NOT NULL | | Текст в Markdown с разделами по ссылкам. |
| `posted_at` | `timestamptz` | NOT NULL | | Когда опубликован; без даты — когда найден. |
| `content_hash` | `text` | NOT NULL | | Хэш текста автора для поиска копий. |
| статус разбора | | | | Как у `telegram_messages`. |
| `not_vacancy_reason` | `text` | NULL | | Как у `telegram_messages`. |
| `note` | `text` | NULL | | Как у `telegram_messages`. |
| `duplicate_of_id` **FK** | `text` | NULL | | Оригинал копии → `linkedin_posts.post_id`, `ON DELETE SET NULL`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK | как у `telegram_messages` | Статус, причина и оригинал согласованы. |
| INDEX | `(content_hash)` | Поиск копий. |
| INDEX | `(author_path) WHERE author_path IS NOT NULL` | Посты автора. |

#### `linkedin_post_links`

Ссылка из текста поста. Столбцы и ограничения — как у `telegram_message_links`, только ключ
`(post_id, position)` и `post_id` → `linkedin_posts.post_id`, `ON DELETE CASCADE`.

### API

#### `api_boards`

Доска вакансий одной компании у провайдера с открытым API: Greenhouse, позже Lever или Ashby.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id строки. |
| `provider` | `text` | NOT NULL | | Провайдер API: `greenhouse`. |
| `board_token` | `text` | NOT NULL | | Токен доски у провайдера: `wrike`. |
| `name` | `text` | NOT NULL | | Название для людей. |
| `company_id` **FK** | `uuid` | NOT NULL | | Компания доски → `companies.id`, `ON DELETE RESTRICT`. Все вакансии доски — её. |
| `published_after` | `timestamptz` | NULL | | Курсор: вакансии новее этого момента ещё не читались. |
| расписание | | | | См. «Расписание источника». |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE | `(provider, board_token)` | Одна доска — одна строка. |
| CHECK | `provider IN ('greenhouse')` | Известные провайдеры. |
| INDEX | `(next_run_at) WHERE enabled` | Поиск досок, которые пора опросить. |

#### `api_jobs`

Вакансия с доски. Каждая строка — вакансия, классификация не нужна.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id строки. |
| `board_id` **FK** | `uuid` | NOT NULL | | Доска → `api_boards.id`, `ON DELETE RESTRICT`. |
| `external_id` | `text` | NOT NULL | | Id вакансии у провайдера. |
| `url` | `text` | NOT NULL | | Ссылка на вакансию. |
| `title` | `text` | NOT NULL | | Название как в API. |
| `location_raw` | `text` | NULL | | Место как в API. |
| `content` | `text` | NOT NULL | | Описание в Markdown. |
| `published_at` | `timestamptz` | NOT NULL | | Когда опубликована или обновлена у провайдера. |
| `raw` | `jsonb` | NOT NULL | | Ответ API по вакансии как есть: переразбор без запроса к провайдеру. |
| `closed_at` | `timestamptz` | NULL | | Когда вакансия пропала с доски. NULL — открыта. |
| статус разбора | | | | См. «Статус разбора». `status`: `pending`, `processing`, `done`, `failed`. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| UNIQUE | `(board_id, external_id)` | Одна вакансия доски — одна строка. |
| CHECK | `status IN ('pending', 'processing', 'done', 'failed')` | Статусы API. |

### Общее ядро

#### `vacancies`

Одна роль, извлечённая из элемента домена: сообщения, поста или вакансии API. В элементе бывает
несколько ролей, `position` — номер роли. Поля для показа скопированы сюда, поэтому поиск читает
только эту таблицу.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id строки. |
| `origin` | `text` | NOT NULL | | Домен: `telegram`, `linkedin`, `api`. |
| `telegram_message_id` **FK** | `uuid` | NULL | | Элемент Telegram → `telegram_messages.id`, `ON DELETE CASCADE`. |
| `linkedin_post_id` **FK** | `text` | NULL | | Элемент LinkedIn → `linkedin_posts.post_id`, `ON DELETE CASCADE`. |
| `api_job_id` **FK** | `uuid` | NULL | | Элемент API → `api_jobs.id`, `ON DELETE CASCADE`. |
| `position` | `smallint` | NOT NULL | | Номер роли в элементе с 0. |
| `source_url` | `text` | NOT NULL | | Ссылка на элемент. |
| `posted_at` | `timestamptz` | NOT NULL | | Дата публикации элемента. |
| `source_name` | `text` | NOT NULL | | Канал, поиск или доска. |
| `author_name` | `text` | NULL | | Автор поста или канал. |
| `author_url` | `text` | NULL | | Ссылка на автора. |
| `duplicate_of_id` **FK** | `uuid` | NULL | | Та же роль, сохранённая раньше из другого элемента → `vacancies.id`, `ON DELETE SET NULL`. Поиск показывает только строки с NULL. |
| `title` | `text` | NOT NULL | | Название роли как в тексте. |
| `company` | `text` | NULL | | Компания как в тексте. |
| `company_url` | `text` | NULL | | Сайт или страница компании. |
| `hiring_party` | `text` | NOT NULL | | Кто нанимает: `employer`, `agency`, `unknown`. |
| `company_id` **FK** | `uuid` | NULL | | Компания из справочника → `companies.id`, `ON DELETE RESTRICT`. NULL — ключей компании нет. |
| `occupation_id` **FK** | `text` | NOT NULL | | Профессия → `occupations.id`, `ON DELETE RESTRICT`; `root` — отнести некуда. |
| `suggested_occupation` | `text` | NULL | | Профессия словами модели, если подходящего листа в дереве нет. |
| `seniority` | `text` | NULL | | `intern`, `junior`, `middle`, `senior`, `lead`, `principal`. |
| `experience_years_min` | `smallint` | NULL | | Минимум лет опыта; CHECK `0..30`. |
| `workplace` | `text` | NULL | | `remote`, `hybrid`, `onsite`. |
| `is_remote_from_anywhere` | `boolean` | NOT NULL | | Можно работать из любой страны. |
| `locations` | `text[]` | NOT NULL | `'{}'` | `raw` мест по порядку, включая «откуда угодно»: копия для поиска. |
| `employment_types` | `text[]` | NOT NULL | `'{}'` | `full_time`, `part_time`, `contract`, `freelance`, `internship`. |
| `salary_min`, `salary_max` | `numeric` | NULL | | Вилка зарплаты. |
| `salary_currency` | `text` | NULL | | Код ISO 4217. |
| `salary_period` | `text` | NULL | | `year`, `month`, `day`, `hour`. |
| `salary_raw` | `text` | NULL | | Зарплата дословно. |
| `salary_gross` | `boolean` | NULL | | `true` — до налогов, `false` — на руки. |
| `equity` | `boolean` | NULL | | Предлагают долю или опционы. |
| `skills` | `text[]` | NOT NULL | `'{}'` | Обязательные навыки. |
| `nice_skills` | `text[]` | NOT NULL | `'{}'` | Навыки «будет плюсом». |
| `languages` | `jsonb` | NOT NULL | `'[]'` | Языки: `[{code, level}]`, `code` — ISO 639-1, `level` — CEFR или `native`. |
| `relocation` | `boolean` | NULL | | Помогают с переездом. |
| `visa_sponsorship` | `boolean` | NULL | | Спонсируют визу. |
| `apply` | `jsonb` | NOT NULL | | Как откликнуться: `{urls, emails, directMessage}`. |
| `summary` | `text` | NOT NULL | | Одно-два предложения на русском о роли. |
| `responsibilities` | `text[]` | NOT NULL | `'{}'` | Обязанности пунктами. |
| `requirements` | `text[]` | NOT NULL | `'{}'` | Требования пунктами. |
| `benefits` | `text[]` | NOT NULL | `'{}'` | Условия пунктами. |
| `search_vector` | `tsvector` | NOT NULL | generated | Полнотекстовый поиск: название — A, компания и навыки — B, остальное — C. |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL | `now()` | Время извлечения и последнего изменения. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK | `num_nonnulls(telegram_message_id, linkedin_post_id, api_job_id) = 1` | Роль взята ровно из одного элемента. |
| CHECK | `origin` совпадает с заполненным FK | Домен и ссылка не расходятся. |
| UNIQUE | `(telegram_message_id, position)`, `(linkedin_post_id, position)`, `(api_job_id, position)` | Номер роли уникален внутри элемента. |
| CHECK | `jsonb_typeof(languages) = 'array'` | Языки — массив. |
| INDEX | GIN `(search_vector)` | Полнотекстовый поиск. |
| INDEX | `(posted_at) WHERE duplicate_of_id IS NULL` | Лента новых вакансий. |
| INDEX | `(company_id)`, `(occupation_id)` | Фильтры по компании и профессии. |

#### `vacancy_locations`

Одно место вакансии, сведённое к гео-справочнику: регион, страна или город вместе со страной.
Нераспознанное место хранится только текстом.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `vacancy_id` **PK, FK** | `uuid` | NOT NULL | | Вакансия → `vacancies.id`, `ON DELETE CASCADE`. |
| `position` **PK** | `smallint` | NOT NULL | | Номер места с 0. |
| `role` | `text` | NOT NULL | | `office` — где офис, `hiring` — откуда можно работать. |
| `resolution` | `text` | NOT NULL | | `resolved`, `partial` (страна без города), `not_found`, `ambiguous`. |
| `region_code` **FK** | `text` | NULL | | Регион → `geo_regions.code`. |
| `country_code` **FK** | `char(2)` | NULL | | Страна; у города — страна города → `geo_countries.code`. |
| `city_id` **FK** | `integer` | NULL | | Город; `(city_id, country_code)` → `geo_cities (id, country_code)`. |
| `raw` | `text` | NOT NULL | | Место словами текста: «Berlin (hybrid)». |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| CHECK | `region_code IS NULL OR (country_code IS NULL AND city_id IS NULL)` | Регион исключает страну и город. |
| CHECK | `city_id IS NULL OR country_code IS NOT NULL` | У города есть страна. |
| CHECK | `(resolution IN ('not_found', 'ambiguous')) = (ссылок нет)` | У нераспознанного места нет ссылок. |
| CHECK | `raw <> ''` | Текст места не пустой. |

#### `ingest_runs`

Один опрос одного источника любого домена с итогом. По нему дашборд считает ошибки опросов.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id строки. |
| `origin` | `text` | NOT NULL | | Домен источника. |
| `source_key` | `text` | NOT NULL | | Ключ источника: `username`, id поиска или доски. Без FK: источники в трёх таблицах. |
| `status` | `text` | NOT NULL | | `done` — дочитан, `more` — продолжение в очереди, `failed` — сбой. |
| `inserted` | `integer` | NOT NULL | | Сколько новых элементов записано; CHECK `>= 0`. |
| `error` | `text` | NULL | | Ошибка; CHECK: есть ровно при `failed`. |
| `started_at` | `timestamptz` | NOT NULL | | Начало опроса. |
| `finished_at` | `timestamptz` | NOT NULL | `now()` | Конец опроса. |

| Ограничение | Условие | Смысл |
| --- | --- | --- |
| INDEX | `(finished_at)` | Период дашборда. |
| INDEX | `(origin, source_key)` | История одного источника. |

#### `companies` и `company_keys`

Компания-работодатель и признаки, по которым к ней относят вакансии.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `companies.id` **PK** | `uuid` | NOT NULL | `gen_random_uuid()` | Id компании. |
| `companies.name` | `text` | NOT NULL | | Название для людей; CHECK `<> ''`. |
| `company_keys.kind` **PK** | `text` | NOT NULL | | Вид ключа: `domain`, `linkedin`, `name`. |
| `company_keys.value` **PK** | `text` | NOT NULL | | Значение ключа в нормальной форме. |
| `company_keys.company_id` **FK** | `uuid` | NOT NULL | | Компания → `companies.id`, `ON DELETE RESTRICT`. |
| `created_at` (обе), `updated_at` (`companies`) | `timestamptz` | NOT NULL | `now()` | Время создания и изменения. |

#### `occupations`

Узел дерева профессий: домен, направление или конкретная профессия. Корень один — `root`.

| Столбец | Тип | NULL | По умолчанию | Описание |
| --- | --- | --- | --- | --- |
| `id` **PK** | `text` | NOT NULL | | Slug узла: `frontend`; CHECK `^[a-z][a-z0-9_]*$`. |
| `parent_id` **FK** | `text` | NULL | | Родитель → `occupations.id`; NULL только у `root`. |
| `name` | `text` | NOT NULL | | Название для карточки. |
| `description` | `text` | NOT NULL | | Определение узла для модели, часть промпта. |
| `archived_at` | `timestamptz` | NULL | | Когда узел архивирован. |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL | `now()` | Время создания и изменения. |

#### `geo_*`

Гео-справочник из GeoNames и ручных правок.

| Таблица | Ключ | Столбцы | Что хранит |
| --- | --- | --- | --- |
| `geo_countries` | `code char(2)` | `iso3`, `geoname_id`, `continent`, `name_en`, `name_ru`, `population` | страна |
| `geo_regions` | `code text` | `name_en`, `name_ru`, `description`, `archived_at` | регион из нескольких стран: «ЕС» |
| `geo_region_countries` | `(region_code, country_code)` | — | состав региона |
| `geo_cities` | `id integer` | `country_code`, `admin1_code`, `name`, `name_en`, `name_ru`, `lat`, `lng`, `population`, `timezone`, `archived_at` | город |
| `geo_aliases` | `id integer` | `normalized`, `alias`, `lang`, `source`, ровно один из `country_code`, `region_code`, `city_id` | написание места, по которому его узнают |
