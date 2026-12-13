# `@job-market/oxfmt-config`

Общий стиль форматирования oxfmt для всех пакетов и `apps/web`.

## Правила

- **Пакет не зависит от `typescript-config` и `oxlint-config` в `package.json`, а подключает их относительным путём.** Конфиг-пакеты ссылаются друг на друга, и зависимость через `package.json` замкнула бы их в цикл, который turbo не запустит. `oxlint-config` и `typescript-config` друг друга тоже подключают относительным путём, а от `oxfmt-config` зависят через `devDependencies`: он ни от кого из них в `package.json` не зависит, цикла нет.
