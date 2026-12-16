# job-market

Сбор вакансий из открытых источников для анализа рынка и быстрого поиска позиций под свой профиль.

Сейчас в коде: гео-справочник с админкой `/geo`, опрос досок API (Greenhouse) по крону и страница вакансий `/vacancies`. Сбор вакансий переделывается на отдельные доменные пайплайны: модель описана в [docs/architecture](docs/architecture/), план поиска по профилю, оценка соответствия и Inbox — в [пользовательском флоу](docs/01-user-flow.md).

Логи всех пакетов пишет стандартный логгер Effect, его ставит приложение (`apps/web/src/runtime.ts`).

## Пакеты

| Пакет                        | Что делает                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/web`                   | показывает гео-справочник, запускает опрос досок API и разбор их вакансий по крону и применяет миграции базы — [AGENTS.md](apps/web/AGENTS.md) |
| `packages/boards`            | забирает вакансии с досок компаний у провайдеров с открытым API в `provider_vacancies` и разбирает их моделью в `vacancies` — [AGENTS.md](packages/boards/AGENTS.md) |
| `packages/vacancies`         | контракт полей вакансии и её запись в `vacancies` — [AGENTS.md](packages/vacancies/AGENTS.md) |
| `packages/geo`               | ведёт гео-справочник найма и превращает текст места в место с ключом — [AGENTS.md](packages/geo/AGENTS.md) |
| `packages/database`          | таблицы, связи и миграции базы, сервис `Db` — [AGENTS.md](packages/database/AGENTS.md) |
| `packages/typescript-config` | общие настройки TypeScript — [AGENTS.md](packages/typescript-config/AGENTS.md) |
| `packages/oxlint-config`     | общие правила oxlint — [AGENTS.md](packages/oxlint-config/AGENTS.md) |
| `packages/oxfmt-config`      | общий стиль форматирования oxfmt — [AGENTS.md](packages/oxfmt-config/AGENTS.md) |
| `evals`                      | заново даёт агенту смерженные задачи с разными настройками и сравнивает его код с эталоном — [README.md](evals/README.md), [AGENTS.md](evals/AGENTS.md) |

Правила кода для всех пакетов (проверки, архитектура, комментарии, Effect, логирование, тесты) — корневой [AGENTS.md](AGENTS.md); шаги процесса для агентов (открыть PR, ответить на ревью, завести issue, создать пакет) — [.claude/skills](.claude/skills). Как задачи проходят через доску, агентов и ревью — [docs/agents-workflow/README.md](docs/agents-workflow/README.md).

## Разработка

Монорепа на Turborepo и pnpm-воркспейсах, Node 24+ (версия в `.node-version`), локальная база — Postgres из `compose.yaml` в Docker.

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # DATABASE_URL
pnpm db:up             # Postgres на порту 5433 с базами job_market и job_market_test
pnpm db:migrate        # миграции в базу из apps/web/.env.local
pnpm db:migrate:test   # миграции в тестовую базу из apps/web/.env.test
pnpm dev               # apps/web на http://localhost:3000; сам поднимает базу и применяет миграции
pnpm check             # format:check, lint, check-types, turbo boundaries и knip
pnpm test              # тесты пакетов; тесты гео на базе идут в тестовую базу
```

Ещё: `pnpm db:generate` — новая миграция из схемы ([database](packages/database/AGENTS.md)), `pnpm geo:build` — миграция данных справочника ([geo](packages/geo/AGENTS.md)), `pnpm db:down` — остановить базу. CI (`.github/workflows/ci.yml`) сверяет миграции со схемой, применяет их к тестовой базе и запускает `pnpm check` и `pnpm test`.

## Документы

- [Пользовательский флоу](docs/01-user-flow.md) — что пользователь рассказывает о себе, как задаёт поиск и разбирает результаты.
- [Моки экранов](docs/mockups/README.md) — онбординг, Inbox, База, Профиль.
- [Сайт документации](https://job-market-dev.github.io/job-market/) — архитектура, работа агентов и исследования с меню и поиском. Собирается из `docs/` после каждого мержа в main (`mkdocs.yml`, `.github/workflows/docs-site.yml`).
- [Архитектура](docs/architecture/README.md) — карта системы, база данных, фичи со схемами.
- [Работа агентов](docs/agents-workflow/README.md) — доска, PR, ревью и шаблон `AGENTS.md` пакета.
- [Исследования](docs/researches/README.md) — данные о компаниях и их досках вакансий.
- [Спайк поиска](scripts/spike-search.mjs) — `node scripts/spike-search.mjs` с домашнего IP: как гостевой поиск LinkedIn отвечает на профиль «frontend из Аргентины, remote»; отчёт — `spike-out/report.md`.
