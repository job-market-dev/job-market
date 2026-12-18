# Архитектура

Как устроено приложение сейчас. Схемы — Mermaid, GitHub рисует их прямо на этих страницах.

- [Карта системы](map.md) — внешние сервисы, пакеты и сервисы внутри них.
- [База данных](database.md) — ER-схема и описание каждой таблицы с её типами в коде. Страница генерируется из кода.

## Фичи

| Фича | Кто запускает | Что делает |
| --- | --- | --- |
| [Постановка досок в очередь](features/board-polling.md) | Vercel Cron, каждые 15 минут | Берёт доски Greenhouse и Ashby, которым пора, и ставит каждую в очередь опроса. |
| [Опрос доски](features/board-fetch.md) | Vercel Queues, на каждое сообщение `poll-board` | Забирает вакансии одной доски в `provider_vacancies`, новые кладёт в очередь разбора, итог пишет в историю `board_polls` и ставит следующий опрос. |
| [Разбор вакансий моделью](features/vacancy-parsing.md) | Vercel Queues, на каждую новую строку `provider_vacancies` | Превращает строку `provider_vacancies` в вакансию `vacancies`. |
| [Курсы валют](features/currency-rates.md) | Vercel Cron, раз в день | Загружает курсы валют к доллару в `currency_rates`. |
| [Список вакансий](features/vacancy-list.md) | пользователь, страница `/vacancies` | Показывает живые вакансии с полями модели, новые сверху. |
| [Гео-справочник](features/geo-directory.md) | пользователь, страницы `/geo` | Показывает страны, регионы найма, города и поиск места. |
| [Запуск агента доски](features/board-agent.md) | Vercel Cron | Будит workflow агента доски задач в GitHub. |
| [Эвалы агента](features/agent-evals.md) | разработчик, страницы `/evals`; GitHub Actions, workflow `evals.yml` | Конфиги агента, запуск прогонов, итоги и дифф каждой попытки с эталоном. |
| [Исправление PR агентом](features/pr-fix-agent.md) | GitHub Actions, упавшая проверка на PR из ветки `claude/` | Агент правит PR до зелёных проверок, не больше 5 раундов. |

## Общее

Код, который нужен всем фичам сразу. Его правка не требует сверять страницы фич, а программа, которая ищет файлы фичи по вызовам, внутрь него не заходит.

- `packages/database/` — `Db`, схема базы и миграции.
- `apps/web/src/runtime.ts` — `runEffect` и `runtimeFor`: запуск эффектов и лог итога.
- `apps/web/src/app/layout.tsx` — корневой layout и тема Mantine.
- `apps/web/src/app/page.tsx` — главная: только ссылки на `/geo` и `/vacancies`.
- `apps/web/src/proxy.ts`, `apps/web/src/evals-password.ts` — пароль Basic Auth на `/evals` (`EVALS_PASSWORD`); без переменной раздел закрыт.

## Как поддерживать

Правила для авторов — [docs/architecture/AGENTS.md](https://github.com/job-market-dev/job-market/blob/main/docs/architecture/AGENTS.md). Коротко:

- `database.md` и карта пакетов в `map.md` генерируются: `pnpm docs:generate`. Руками их не правят.
- Остальное пишется руками по одной форме. `pnpm check` проверяет, что сгенерированное совпадает с кодом,
  что у каждой точки входа есть фича, каждый сервис есть на карте, а схемы Mermaid разбираются.
- Файлы фичи программа находит по вызовам от её точек входа. Страницы фич, код которых поменял PR,
  пункт за пунктом сверяет с кодом проверка «Docs review».
