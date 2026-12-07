# `@job-market/dashboards`

Собирает JSON дашборда Grafana «Движок» о работе движка на проде: что спаршено, что упало, что отброшено.

## Граница

| Отвечает                                                        | Не отвечает (кто отвечает)                                                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| панели, переменные и SQL дашборда «Движок» в `dist/engine.json` | представления `monitoring.events` и `monitoring.sources`, смысл каждого `kind` — `packages/db/AGENTS.md`, «Схема `monitoring`» |
| ранбук локальной Grafana и роли `grafana` на Neon               | контейнер и provisioning Grafana — `compose.yaml`, `docker/grafana/`                                                           |

Пакет читает только схему `monitoring`: другие таблицы роли `grafana` недоступны.

## API

Экспортов нет. Результат — файл `dist/engine.json`, который пишет скрипт `build` и который Grafana подхватывает из `packages/dashboards/dist` (`docker/grafana/provisioning/dashboards/dashboards.yaml`).

## Устройство

Дашборд «Движок» (`src/engine.ts`) — пять разделов: «Спаршенное» (новые публикации, вакансии), «Ошибки парсинга» (упавшие опросы, непрочитанные ссылки), «Дубли» (публикаций и вакансий), «Не вакансии», «Ошибки экстракции». Каждый показатель — столбцы по дням стопкой по площадкам и таблица по источникам; к ним у непрочитанных ссылок — разбивка по хостам, у упавших опросов, дублей вакансий и ошибок экстракции — последние 20 событий. Переменные «Площадка» и «Источник» общие для всех панелей, по умолчанию выбрано всё. Источник данных у всех панелей один — `job-market-neon` из `docker/grafana/provisioning/datasources/neon.yaml`.

## Правила

- **Схема дашборда v1, а не `dashboardv2`.** v1 читают provisioning из файлов и любая версия Grafana; поэтому в `src/engine.ts` погашено `typescript/no-deprecated`: SDK помечает v1 устаревшей.
- **Запросы — сырой SQL в режиме кода.** В SDK нет типа запроса PostgreSQL, поэтому `query` собирает объект так, как его сохраняет редактор Grafana.
- **Сутки — по UTC.** Часовой пояс дашборда `utc`, группировка по дням — `$__timeGroupAlias(at, '1d')`: графики совпадают у всех, кто смотрит.
- **Дашборд сам не обновляется.** Автообновление выключено, а чаще раза в 5 минут его не включить (`GF_DASHBOARDS_MIN_REFRESH_INTERVAL` в `compose.yaml`): каждый запрос будит Neon, а часы его работы платные.
- **Новый вид события — новая панель.** Тип `EventKind` берётся из `@job-market/db/values`, поэтому переименованный или удалённый `kind` ломает сборку типов, а новый требует только панели в `src/engine.ts`; порядок правки схемы — `packages/db/AGENTS.md`, раздел «Правила», правило «Новый статус публикации или вид события».

## Ограничения

- **Сборку дашборда не проверяет CI.** `pnpm check` и `pnpm test` не запускают `build`: правку `src/` проверяют сборкой и сравнением `dist/engine.json` до и после.

## Зависимости

- Использует: `@grafana/grafana-foundation-sdk` (построители дашборда и панелей); `@job-market/db/values` (тип вида события `EventKind`).
- Используют: корневой скрипт `grafana:up`; `compose.yaml` монтирует `dist/` в контейнер Grafana.

## Команды

| Команда                                      | Что делает                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm --filter @job-market/dashboards build` | пишет `dist/engine.json`                                                        |
| `pnpm grafana:up`                            | собирает дашборд и поднимает Grafana на `http://localhost:3001` (admin / admin) |

Grafana работает только на машине владельца, в Docker, и читает только базу прода на Neon — не локальную.

**Роль `grafana` на Neon.** Один раз, той ролью, под которой сборка применяет миграции (`DATABASE_URL` прода), после деплоя миграции `20261125030305_monitoring`:

```sql
CREATE ROLE grafana LOGIN PASSWORD '…';
GRANT USAGE ON SCHEMA monitoring TO grafana;
GRANT SELECT ON ALL TABLES IN SCHEMA monitoring TO grafana;
ALTER DEFAULT PRIVILEGES IN SCHEMA monitoring GRANT SELECT ON TABLES TO grafana;
```

`ALTER DEFAULT PRIVILEGES` нужен потому, что drizzle-kit пересоздаёт представление при смене его SQL, и новое получает права само. Представления выполняются с правами владельца, поэтому прав на таблицы роли не нужно: `SELECT` из `publications` под ней — `permission denied`. Пароль утёк — `ALTER ROLE grafana PASSWORD '…'`.

**Запуск на своей машине.**

```bash
cp docker/grafana/.env.example docker/grafana/.env   # хост Neon, база, пароль роли grafana
pnpm grafana:up
```

Без `docker/grafana/.env` compose не поднимает Grafana и называет файл: в `compose.yaml` он `required: true`. Файл не попадает в git; Grafana подставляет переменные из него в provisioning, поэтому пароль не лежит в репозитории.
