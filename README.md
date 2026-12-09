# job-market

Сбор вакансий из открытых источников для анализа рынка и быстрого поиска позиций под свой профиль.

Сейчас в коде: сбор и разбор вакансий по расписанию (Vercel Cron и Vercel Queues), поиск вакансий `/vacancies` и гео-админка `/geo`. План поиска по профилю, оценка соответствия и Inbox из [пользовательского флоу](docs/01-user-flow.md) описаны только в документах.

## Как устроено

1. **Источник** — строка `sources`: Telegram-канал, поиск постов LinkedIn или доска вакансий компании на Greenhouse или Ashby.
2. **Тик.** Раз в час тик движка берёт источники, которые пора опросить, и кладёт на каждый задание опроса в очередь ([engine](packages/engine/AGENTS.md); роуты, расписание и очереди Vercel — [apps/web](apps/web/AGENTS.md)).
3. **Опрос.** Задание опроса зовёт `drain` коннектора источника ([connectors](packages/connectors/AGENTS.md)): он читает новые публикации, дочитывает в них ссылки LinkedIn ([enricher](packages/enricher/AGENTS.md) через [apify](packages/apify/AGENTS.md)) и пишет публикации со статусом `pending`.
4. **Расписание.** Движок пишет итог опроса в расписание источника и ставит на каждую новую публикацию задание разбора.
5. **Разбор.** Задание разбора берёт публикацию, отсеивает копию по хэшу текста и зовёт `mine` коннектора; на сбой моделей движок даёт до трёх попыток.
6. **Классификатор.** Публикацию канала или поиска сначала оценивает [classifier](packages/classifier/AGENTS.md): вакансия ли это. Публикация доски — всегда вакансия.
7. **Экстрактор.** [extractor](packages/extractor/AGENTS.md) разбирает вакансию на роли: название, профессия из дерева, места, навыки, условия. Текст для обеих моделей готовит [publication-text](packages/publication-text/AGENTS.md).
8. **Места и компании.** Места ролей сводятся к гео-справочнику ([geo](packages/geo/AGENTS.md)), работодатель — к карточке компании ([companies](packages/companies/AGENTS.md)).
9. **Вакансии.** Роли пишутся вакансиями без дублей, публикация получает итог разбора. Таблицы, миграции и сервис `Db` — [db](packages/db/AGENTS.md).
10. **Поиск.** Страница `/vacancies` ищет по поисковому вектору вакансий и фильтрует по профессии, месту, опыту, навыкам, зарплате и компании ([apps/web](apps/web/AGENTS.md), раздел «Правила»).

Логи всех пакетов идут в один вывод pino ([logger](packages/logger/AGENTS.md)). Работу движка на проде показывает дашборд Grafana «Движок» ([dashboards](packages/dashboards/AGENTS.md)).

## Пакеты

| Пакет                        | Что делает                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/web`                   | показывает вакансии и гео-справочник, запускает движок в роутах Next.js — [AGENTS.md](apps/web/AGENTS.md) |
| `packages/engine`            | решает, когда опрашивать источники и разбирать публикации, и что делать с итогом — [AGENTS.md](packages/engine/AGENTS.md) |
| `packages/connectors`        | читает источники и пишет публикации (`drain`), разбирает публикацию в вакансии (`mine`) — [AGENTS.md](packages/connectors/AGENTS.md) |
| `packages/classifier`        | решает, вакансия ли публикация, а если нет — почему — [AGENTS.md](packages/classifier/AGENTS.md) |
| `packages/extractor`         | достаёт из вакансии её роли: поля, профессию и места — [AGENTS.md](packages/extractor/AGENTS.md) |
| `packages/publication-text`  | показывает публикацию языковой модели одним и тем же текстом — [AGENTS.md](packages/publication-text/AGENTS.md) |
| `packages/enricher`          | дочитывает ссылки в тексте публикации и дописывает прочитанное в текст — [AGENTS.md](packages/enricher/AGENTS.md) |
| `packages/apify`             | запускает акторы Apify, ждёт запуски и читает датасет — [AGENTS.md](packages/apify/AGENTS.md) |
| `packages/geo`               | ведёт гео-справочник найма и превращает текст места в место с ключом — [AGENTS.md](packages/geo/AGENTS.md) |
| `packages/companies`         | относит вакансию к компании по ключам и сливает дубли компаний — [AGENTS.md](packages/companies/AGENTS.md) |
| `packages/db`                | таблицы, связи и миграции базы, сервис `Db` — [AGENTS.md](packages/db/AGENTS.md) |
| `packages/database`          | таблицы и связи базы сбора вакансий — [AGENTS.md](packages/database/AGENTS.md) |
| `packages/dashboards`        | собирает JSON дашборда Grafana «Движок» — [AGENTS.md](packages/dashboards/AGENTS.md) |
| `packages/logger`            | пишет логи приложения и пакетов в один вывод pino — [AGENTS.md](packages/logger/AGENTS.md) |
| `packages/typescript-config` | общие настройки TypeScript — [AGENTS.md](packages/typescript-config/AGENTS.md) |
| `packages/oxlint-config`     | общие правила oxlint — [AGENTS.md](packages/oxlint-config/AGENTS.md) |
| `packages/oxfmt-config`      | общий стиль форматирования oxfmt — [AGENTS.md](packages/oxfmt-config/AGENTS.md) |

Правила для всех пакетов (комментарии, Effect, логирование, тесты, новый пакет) — корневой [AGENTS.md](AGENTS.md).

## Разработка

Монорепа на Turborepo и pnpm-воркспейсах, Node 24+ (версия в `.node-version`), локальная база — Postgres из `compose.yaml` в Docker.

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # DATABASE_URL, ключи AI Gateway и Apify, CRON_SECRET
pnpm db:up             # Postgres на порту 5433 с базами job_market и job_market_test
pnpm db:migrate        # миграции в базу из apps/web/.env.local
pnpm db:migrate:test   # миграции в тестовую базу из apps/web/.env.test
pnpm dev               # apps/web на http://localhost:3000; сам поднимает базу и применяет миграции
pnpm check             # format:check, lint, check-types, turbo boundaries и knip
pnpm test              # тесты всех пакетов; тесты на базе идут в тестовую базу
```

Ещё: `pnpm db:generate` — новая миграция из схемы ([db](packages/db/AGENTS.md)), `pnpm geo:build` — миграция данных справочника ([geo](packages/geo/AGENTS.md)), `pnpm grafana:up` — локальная Grafana ([dashboards](packages/dashboards/AGENTS.md)), `pnpm db:down` — остановить базу. CI (`.github/workflows/ci.yml`) сверяет миграции со схемой, применяет их к тестовой базе и запускает `pnpm check` и `pnpm test`.

## Документы

- [Пользовательский флоу](docs/01-user-flow.md) — что пользователь рассказывает о себе, как задаёт поиск и разбирает результаты.
- [Моки экранов](docs/mockups/README.md) — онбординг, Inbox, База, Профиль.
- [Планы реализации](docs/plans/) — по файлу на фичу: сценарии, архитектура, модель данных, правила, этапы. Открывать в браузере.
- [Шаблон документации пакета](docs/package-agents-template.md) — как писать `AGENTS.md` пакета.
- [Спайк поиска](scripts/spike-search.mjs) — `node scripts/spike-search.mjs` с домашнего IP: как гостевой поиск LinkedIn отвечает на профиль «frontend из Аргентины, remote»; отчёт — `spike-out/report.md`.
