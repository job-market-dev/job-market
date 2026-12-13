# `@job-market/typescript-config`

Общие настройки TypeScript для всех пакетов и `apps/web`. TypeScript здесь только проверяет типы и ничего не собирает.

## Правила

- **Меняешь настройки плагина `@effect/language-service` в `base.json` — повтори их в `nextjs.json`.** Список `plugins` при `extends` не сливается, а заменяется целиком, поэтому `nextjs.json` хранит свою копию.
- **Диагностики Effect видит только `effect-tsgo tsc`.** Обычный `tsc` плагин пропускает, поэтому пакет с Effect проверяет типы через `effect-tsgo` и ставит `@effect/tsgo` сам.
- **Пакет не зависит от `oxlint-config` в `package.json`, а подключает его относительным путём:** иначе конфиг-пакеты замкнутся в цикл, который turbo не запустит. От `oxfmt-config` зависеть через `devDependencies` можно: сам `oxfmt-config` в `package.json` ни от кого не зависит.

## Почему так настроено

- **`unstableApiUsage` выключено.** `effect/http` и `effect/ai` помечены нестабильными, а пакеты пользуются ими по замыслу: правило горело бы на каждом импорте.
- **Подсказки плагина не попадают в вывод `tsc`** (`includeSuggestionsInTsc: false`). Они не валят проверку и только засоряют вывод.
