# `@job-market/oxlint-config`

Задаёт общие правила oxlint для всех пакетов и `apps/web`.

## Граница

| Отвечает                                     | Не отвечает (кто отвечает)                             |
| -------------------------------------------- | ------------------------------------------------------ |
| правила линтера, категории, type-aware режим | настройки TypeScript — `@job-market/typescript-config` |
| исключения из правил, общие для всех пакетов | форматирование — `@job-market/oxfmt-config`            |

## API

| Что         | Зачем                                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base.json` | type-aware правила для всех пакетов; correctness, suspicious, pedantic, perf — ошибки; предупреждения и неиспользованные директивы `oxlint-disable` валят прогон |
| `next.json` | `base.json` + react, react-perf, jsx-a11y, nextjs и окружение браузера; для `apps/web`                                                                           |

## Правила

- **`typescript/prefer-readonly-parameter-types` выключено.** Сервисы, слои, ошибки и схемы Effect — классы, строки drizzle и `Date` тоже не сделать глубоко readonly; правило пришлось бы гасить почти в каждом файле.
- **`eslint/require-await` выключено.** Колбэки `Effect.tryPromise` и `Effect.promise` объявлены `async`, чтобы возвращать промис, но часто сами ничего не ждут.
- **`typescript/consistent-return` выключено.** В генераторах `Effect.fn` ветка с ошибкой пишется `return yield* new XError(...)`, а остальные ветки значения не возвращают или выходят голым `return`.
- **Типы объявляются через `type`, не `interface`.** Одна форма объявления на весь проект.
- **Default export запрещён**, кроме `*.config.ts`, `*.config.mjs` и `src/app/**/*.tsx` в `next.json`: их default export требуют инструменты и Next.
- **Файл — до 500 строк, функция — до 100.** В `*.test.ts` лимит на функцию снят: `describe` — одна большая функция.
- **В `*.test.ts` выключено `typescript/no-floating-promises`.** `describe` и `test` из `node:test` возвращают промис, который ждать не нужно: раннер сам дожидается тестов.

- **Запуск и разбор `Exit` — только в `runtime.ts` (`no-restricted-properties`):** `Effect.run*`, `Effect.exit` и любые `Exit.*` запрещены везде, кроме `**/src/runtime.ts`, `*.test.ts`, `*.test-utils.ts` и `**/scripts/**` (корневой `AGENTS.md`, раздел «Effect», «Граница запуска»). Правило видит только запись через точку: `Effect.runPromise`, а не импорт `runPromise` из `effect/Effect`.
- **`Effect.flatMap` и `Effect.andThen` запрещены там же (`no-restricted-properties`):** шаги пишутся через `yield*` (корневой `AGENTS.md`, раздел «Effect», «Линейный код»).
- **Запрещённые импорты (`no-restricted-imports`):** `pino` и `pino-pretty` — ни в одном пакете (логгер один — Effect), `pg` и `@effect/sql-pg` — только в `db` (пул базы один, `Db`), `@effect/ai-anthropic` — пока ни в одном пакете. Пакет, которому импорт разрешён, переопределяет правило в своём `.oxlintrc.json` списком без этого импорта. `drizzle-orm` не запрещён: запросы строят пакеты сами поверх `Db`.

## Зависимости

- Использует: `oxlint`, `oxlint-tsgolint` (type-aware правила).
- Используют: все пакеты и `apps/web` через `extends` в `.oxlintrc.json`; `typescript-config` и `oxfmt-config` — относительным путём `../oxlint-config/base.json`.
