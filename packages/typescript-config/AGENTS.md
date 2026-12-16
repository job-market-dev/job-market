# `@job-market/typescript-config`

Общие настройки TypeScript и диагностики Effect для всех пакетов.

- **Диагностики Effect — плагин `@effect/language-service` в `base.json`.** Его читает только `effect-tsgo tsc` (`check-types` пакета), обычный `tsc` плагин пропускает. Правила корневого `AGENTS.md`, которые видно по типам, подняты до `error`.
- **`unstableApiUsage` выключено:** `effect/http` и `effect/ai` помечены нестабильными, а пакеты зовут их по замыслу.
- **`nextjs.json` повторяет плагин Effect:** `plugins` при `extends` не сливаются, а заменяются.
