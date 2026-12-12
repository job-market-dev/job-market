---
name: new-package
description: Как создать новый пакет в packages/ этого монорепозитория. Читай перед созданием пакета.
---

# Новый пакет

Образец — `packages/geo`.

- **Файлы:** `package.json`, `tsconfig.json`, `.oxlintrc.json`, `oxfmt.config.ts`, `turbo.json`, `AGENTS.md`, `CLAUDE.md`.
  - `.oxlintrc.json` подключает `@job-market/oxlint-config` через `extends`.
  - `oxfmt.config.ts` реэкспортирует `baseConfig` из `@job-market/oxfmt-config`.
  - `turbo.json` — тег слоя (`tooling`, `infra`, `domain`, `pipeline`, `orchestration`): пакет зависит только от слоёв ниже себя.
  - `AGENTS.md` — по шаблону [`docs/package-agents-template.md`](../../../docs/package-agents-template.md).
  - `CLAUDE.md` — одна строка `@AGENTS.md`: без неё Claude Code не подхватит `AGENTS.md` пакета, потому что в корне есть свой `CLAUDE.md`.
- **Скрипты:** `check-types` (`effect-tsgo tsc --noEmit` для пакета с Effect), `lint`, `format`, `format:check`; `lint:fix` и `test`, если нужны.
- **Тесты на базе берут окружение из `.env.test` пакета:** скрипт `test` запускается с `--env-file=.env.test`, файл лежит в git. В нём только адрес локальной тестовой базы `postgres://job_market:job_market@localhost:5433/job_market_test`, без секретов. На файлы `apps/web` пакет не ссылается: от приложения не зависит никто. Пакету без тестов на базе `--env-file` не нужен.
- **Снятые ответы внешних сервисов — в `fixtures/`, исключены из oxfmt** в `oxfmt.config.ts` пакета: форматирование изменило бы ответ, который проверяет тест.
- **Конфиг-пакеты ссылаются друг на друга относительными путями** (`../oxlint-config/base.json`), а не зависимостями: иначе цикл в графе turbo.
- **Пакет, который попадает в сборку `apps/web` (напрямую или через другой пакет), добавь в `transpilePackages`** в `apps/web/next.config.ts`.
- **Строка в таблице пакетов корневого `README.md`** со ссылкой на `AGENTS.md` пакета.
