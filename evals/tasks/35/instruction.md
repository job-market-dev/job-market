# Перейти на стандартный логгер Effect

### Задача

Перейти со своего логгера `@job-market/logger` (pino и мост `PinoLoggerLayer`) на стандартный логгер Effect. После перехода весь код пишет логи только через `Effect.log*`, а логгер один раз ставится в `apps/web/src/runtime.ts`: `Logger.consoleJson` в production и `Logger.consolePretty()` в остальных окружениях.

### Источник

Обсуждение в треде проекта 2026-12-10. В PR #32 крон пишет логи через `log.with(...)` из `@job-market/logger`, потому что этого требует раздел «Логирование» корневого `AGENTS.md`. Сам пакет остался от старого движка.

### Критерии готовности

- В `apps/web/src/runtime.ts` вместо `PinoLoggerLayer` стоит `Logger.layer` со стандартным логгером Effect. Production определяется по `NODE_ENV`, минимальный уровень `References.MinimumLogLevel` берётся из `LOG_LEVEL`. Обе переменные читаются через `Config`, по умолчанию уровень `Info`.
- Страницы гео (`apps/web/src/app/geo/**`, включая `place-search.tsx`) пишут логи через `Effect.log*`: сбой запроса логируется внутри эффекта, который уходит в `runQuery`, с `Cause` и аннотациями `module: 'geo-admin'`, `action` и параметрами запроса, как сейчас. Импорта `log` из `@job-market/logger` в них нет.
- Роут крона `/api/cron/api-boards` пишет логи через `Effect.log*` с `Effect.annotateLogs({ module: 'cron-api-boards' })`, если PR #32 уже смержен.
- Лог HTTP-запросов удалён: `apps/web/src/request-logging.ts`, `src/instrumentation.ts`, зависимости `@opentelemetry/*` и `logging: { incomingRequests: false }` в `next.config.ts`. Запросы и так видны в логах Vercel.
- Пакет `packages/logger` удалён, ссылок на него нет: зависимости, `transpilePackages` в `next.config.ts`, корневой `README.md`, `AGENTS.md`, сообщения `no-restricted-imports` в `packages/oxlint-config/base.json` и `.oxlintrc.json` пакетов `database` и `geo`. Зависимости `pino` и `pino-pretty` ушли из lock-файла.
- Раздел «Логирование» корневого `AGENTS.md` переписан так: только `Effect.log*`, контекст через `Effect.annotateLogs`, ошибка — `Cause` в `Effect.logError`, логгер ставит приложение, уровень — `LOG_LEVEL`. Из раздела «Effect» убрано исключение про `readLoggerOptions`. `apps/web/AGENTS.md` поправлен под новое поведение: рантайм, таблица переменных окружения без `LOG_FORMAT`, правила про `traceId` и `proxy.ts` убраны.
- `pnpm check` зелёный.

### Вне задачи

- Свой формат JSON поверх `Logger.formatStructured`: берём стандартный вывод как есть.
- Добавление `traceId` запроса в записи логов.
- Логи скриптов `apps/web/scripts` (`console.log` в миграциях).
