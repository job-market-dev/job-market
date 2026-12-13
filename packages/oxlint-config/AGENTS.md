# `@job-market/oxlint-config`

Общие правила oxlint для всех пакетов и `apps/web`.

## Правила

- **Выключенное правило или исключение из правила — с причиной в этом файле.** Без причины следующий агент не поймёт, можно ли его вернуть.
- **Запрещённый импорт разрешают только в пакете-владельце.** Пакет, которому импорт нужен по замыслу, переопределяет `no-restricted-imports` в своём `.oxlintrc.json` списком без этого импорта. Остальным пакетам запрет не снимают: так в проекте остаётся один логгер, один пул базы и один клиент модели.
- **`no-restricted-properties` видит только вызов через точку.** `Effect.runPromise` правило поймает, а `runPromise`, импортированный из `effect/Effect`, — нет.
- **Пакет не зависит от `typescript-config` в `package.json`, а подключает его относительным путём:** иначе конфиг-пакеты замкнутся в цикл, который turbo не запустит. От `oxfmt-config` зависеть через `devDependencies` можно: сам `oxfmt-config` в `package.json` ни от кого не зависит.

## Почему выключены правила

- **`typescript/prefer-readonly-parameter-types`.** Сервисы, слои, ошибки и схемы Effect — классы, строки drizzle и `Date` тоже нельзя сделать глубоко readonly: правило пришлось бы гасить почти в каждом файле.
- **`eslint/require-await`.** Колбэки `Effect.tryPromise` и `Effect.promise` объявлены `async`, чтобы вернуть промис, но часто сами ничего не ждут.
- **`typescript/consistent-return`.** В `Effect.fn` ветка с ошибкой пишется `return yield* new XError(...)`, а остальные ветки значения не возвращают.
- **`typescript/no-floating-promises` в `*.test.ts`.** `describe` и `test` из `node:test` возвращают промис, который раннер дожидается сам.
- **Лимит длины функции в `*.test.ts`.** `describe` — одна большая функция.
- **`import/no-default-export` в `*.config.*` и страницах Next.** Default export там требуют инструменты и Next.
- **`no-restricted-properties` в `runtime.ts`, `*.test.ts`, `*.test-utils.ts` и скриптах.** Эффект запускает только `runEffect` из `runtime.ts`, а тесты и скрипты сами себе точка входа (корневой `AGENTS.md`, «Effect» → «Запуск»).
- **`react/react-in-jsx-scope` в `next.json`.** С новым JSX-трансформом `React` в области видимости не нужен.
