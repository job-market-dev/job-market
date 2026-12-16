# `@job-market/oxlint-config`

Общие правила oxlint для всех пакетов.

- **Выключенные правила не включай обратно:** `prefer-readonly-parameter-types` (классы Effect, строки drizzle и `Date` не сделать глубоко readonly), `require-await` (колбэки `Effect.tryPromise` объявлены `async`, но могут ничего не ждать), `consistent-return` (`return yield* new XError(...)` в генераторах).
- **Разрешение запрещённого импорта даёт пакету его `.oxlintrc.json`** списком `no-restricted-imports` без этого импорта: `pg` и `@effect/sql-pg` — только `database`, `@effect/ai-anthropic` — только `boards`.
- **`no-restricted-properties` видит только запись через точку** (`Effect.runPromise`), а не импорт `runPromise` из `effect/Effect`: так обходить запрет нельзя.
