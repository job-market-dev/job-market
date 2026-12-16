# Архитектура

Как устроено приложение сейчас. Схемы — Mermaid, GitHub рисует их прямо на этих страницах.

- [Карта системы](map.md) — внешние сервисы, пакеты и сервисы внутри них.
- [База данных](database.md) — ER-схема и описание каждой таблицы с её типами в коде. Страница генерируется из кода.

## Фичи

| Фича | Кто запускает | Что делает |
| --- | --- | --- |
| [Опрос досок вакансий](features/board-polling.md) | Vercel Cron, каждые 15 минут | Забирает вакансии с досок Greenhouse и Ashby в `provider_vacancies`, новые кладёт в очередь разбора. |
| [Разбор вакансий моделью](features/vacancy-parsing.md) | Vercel Queues, на каждую новую строку `provider_vacancies` | Превращает строку `provider_vacancies` в вакансию `vacancies`. |
| [Курсы валют](features/currency-rates.md) | Vercel Cron, раз в день | Загружает курсы валют к доллару в `currency_rates`. |
| [Список вакансий](features/vacancy-list.md) | пользователь, страница `/vacancies` | Показывает открытые вакансии, новые сверху. |
| [Гео-справочник](features/geo-directory.md) | пользователь, страницы `/geo` | Показывает страны, регионы найма, города и поиск места. |
| [Запуск агента доски](features/board-agent.md) | Vercel Cron | Будит workflow агента доски задач в GitHub. |

## Как поддерживать

Правила для авторов — [docs/architecture/AGENTS.md](https://github.com/job-market-dev/job-market/blob/main/docs/architecture/AGENTS.md). Коротко:

- `database.md` и карта пакетов в `map.md` генерируются: `pnpm docs:generate`. Руками их не правят.
- Остальное пишется руками по одной форме. `pnpm check` проверяет, что сгенерированное совпадает с кодом
  и что у каждой страницы, роута и крона есть страница фичи. Смысл схем сверяет ревьюер PR.
