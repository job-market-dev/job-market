# Перенести миграции в @job-market/database и начать историю заново

### Задача

Сделать `@job-market/database` единственным владельцем схемы и миграций базы и начать историю миграций заново, в стандартном месте drizzle: папка `packages/database/migrations`, журнал — стандартная таблица `drizzle.__drizzle_migrations`. Миграции работают в пайплайне так же, как сейчас у `packages/db`: генерация, проверка в CI, применение к тестовой базе и при production-деплое.

**Зависит от #14** (пакет и таблица `vacancies`) **и PR #21** (удаление старых таблиц: после него в старом пакете остаются только `geo_*`). Брать после мержа обоих.

1. **Перенос в новый пакет.** Таблицы `geo_*`, сервис `Db`, `migrateDatabase` и `MIGRATIONS_FOLDER` переезжают из `packages/db` в `packages/database`. Потребители (`apps/web`, `packages/geo` и прочие, что останутся после #21) импортируют из нового пакета. `packages/db` удаляется целиком вместе со старой папкой `migrations`.
2. **Новая история.**
   - Первая миграция — `drizzle-kit generate` по текущей схеме: `geo_*` и `vacancies`.
   - Затем данные гео заново генератором: `pnpm geo:build geonames` и `pnpm geo:build manual`. Генератор должен писать в новую папку. Справочник целиком воспроизводится из кода, поэтому данные не теряются.
3. **Пайплайн.** `pnpm db:generate`, `db:migrate`, `db:migrate:test`, шаг CI «Migrations match the schema» и `buildCommand` в `apps/web/vercel.json` смотрят на новый пакет.
4. **Прод.** Старый журнал на проде несовместим с новой историей, поэтому базу один раз сбрасывают руками до мержа: удаляют схемы `public` и `drizzle` и создают пустую `public`. После этого production-деплой применяет все миграции с нуля одной транзакцией. Ценных данных на проде нет: после #21 там только гео, а оно восстанавливается миграциями. Команды сброса и порядок «сброс → merge → проверка» описать в PR, сброс делает человек. Локальную базу разработчика пересоздать: `pnpm db:down` с удалением тома, затем `pnpm db:up`.

### Источник

- Текущий пайплайн миграций: [`packages/db/src/migrate.ts`](packages/db/src/migrate.ts), [`apps/web/scripts/migrate.ts`](apps/web/scripts/migrate.ts), [`.github/workflows/ci.yml`](.github/workflows/ci.yml), [`apps/web/vercel.json`](apps/web/vercel.json).
- Генератор гео и его правила: [`packages/geo/AGENTS.md`](packages/geo/AGENTS.md).
- Модель таблиц: [`docs/architecture/ingestion-schema/README.md`](docs/architecture/ingestion-schema/README.md).

### Критерии готовности

- [ ] `packages/db` и его миграции удалены; импортов `@job-market/db` в репозитории нет.
- [ ] В `packages/database/migrations` только новая история: схема (`geo_*` + `vacancies`) и данные гео от `geo:build`.
- [ ] Журнал — стандартная `drizzle.__drizzle_migrations`, `migrationsTable` и `migrationsSchema` не переопределены.
- [ ] `pnpm db:generate` без изменений схемы не создаёт файлов; CI падает, если схема изменена без миграции.
- [ ] `pnpm db:migrate:test` в CI поднимает пустую базу до `geo_*` с данными и `vacancies`; повторный запуск ничего не делает. Тесты `@job-market/geo` проходят.
- [ ] `buildCommand` в `apps/web/vercel.json` применяет миграции нового пакета.
- [ ] В описании PR — шаги ручного сброса прода и проверка после деплоя (`count(*)` по `geo_countries`, `geo_cities`, `geo_aliases`).

### Вне задачи

- Остальные таблицы модели (`vacancy_locations`, `vacancy_skills`, `skills`, `currency_rates`, компании, профессии).
- Сам сброс прода: его делает человек по шагам из PR.
