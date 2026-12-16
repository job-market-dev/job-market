# `@job-market/oxfmt-config`

Общий стиль форматирования oxfmt для всех пакетов.

- **`oxfmt.config.ts` пакета реэкспортирует `baseConfig`, свои настройки — `{ ...baseConfig, ... }`.**
- **`typescript-config` и `oxlint-config` подключаются относительными путями, а не зависимостями:** иначе цикл в графе turbo.
