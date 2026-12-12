# `@job-market/typescript-config`

Задаёт общие настройки TypeScript для всех пакетов и `apps/web`.

## Граница

| Отвечает                                               | Не отвечает (кто отвечает)                                   |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| строгость компилятора, модули, цель сборки             | правила линтера — `@job-market/oxlint-config`                |
| диагностики Effect (плагин `@effect/language-service`) | запуск диагностик — `effect-tsgo tsc` в `check-types` пакета |
|                                                        | сборку и запуск: tsc только проверяет типы (`noEmit`)        |

## API

| Что           | Зачем                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `base.json`   | строгий режим, `nodenext`, `noEmit`; импорты с расширением `.ts` разрешены (`allowImportingTsExtensions`) |
| `node.json`   | `base.json` + типы Node; для пакетов                                                                      |
| `nextjs.json` | `base.json` + DOM, `bundler`, JSX, плагин `next` и тот же плагин Effect; для `apps/web`                   |

## Правила

- **Диагностики Effect — в `base.json`, плагин `@effect/language-service`.** Его читает `effect-tsgo tsc` из `@effect/tsgo`, которым `check-types` проверяет пакеты с Effect; обычный `tsc` плагин пропускает. Правила корневого `AGENTS.md` (раздел «Effect»), которые видно по типам, подняты до `error`: явный `concurrency`, `Clock` и `DateTime` вместо `Date`, `Config` вместо `process.env`, `catchTag` вместо разбора `_tag`, `return yield*`, брошенный `Effect` и другие.
- **`unstableApiUsage` выключено.** `effect/http` и `effect/ai` помечены нестабильными, а пакеты зовут их по замыслу: правило горело бы на каждом импорте.
- **Подсказки (`suggestion`) в вывод `tsc` не идут** (`includeSuggestionsInTsc: false`): они не валят проверку, а только засоряют её вывод.
- **`nextjs.json` повторяет плагин Effect:** `plugins` в `tsconfig` не сливаются при `extends`, а заменяются.

## Зависимости

- Использует: `typescript`; плагин `@effect/language-service` даёт `@effect/tsgo`, его ставит каждый пакет, где `check-types` зовёт `effect-tsgo`.
- Используют: все пакеты и `apps/web` через `extends` в `tsconfig.json`; `oxlint-config` и `oxfmt-config` — относительным путём `../typescript-config/node.json`.
