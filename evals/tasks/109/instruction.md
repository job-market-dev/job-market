# Опрашивать доски Ashby

### Задача

`BoardFetcher` знает только Greenhouse. Нужна функция провайдера `ashby` и одна доска Ashby в проде, добавленная миграцией данных (компания и доска одним запросом, как сид Airbnb). После мержа крон опрашивает две доски разных провайдеров.

### Источник

- Таблица провайдеров `BoardFetcher` (строка `ashby`), правило «Список всегда полный»: [api-boards-services/README.md](docs/architecture/api-boards-services/README.md).
- Столбцы `raw_jobs` для готовых `workplace` и зарплаты: [ingestion-schema/README.md](docs/architecture/ingestion-schema/README.md).
- Сид Airbnb — образец: [migration.sql](packages/database/migrations/20261210000435_api_boards_airbnb/migration.sql).
- [Ashby Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api).

### Критерии готовности

- [ ] Функция `ashby` берёт слаг из `jobs.ashbyhq.com/{слаг}` (другой хост или путь — `BoardFetchError`) и запрашивает `posting-api/job-board/{слаг}?includeCompensation=true`.
- [ ] Ответ приводится к `BoardRawJob` по таблице провайдера: `externalId` — `id`, `url` — `jobUrl`, места — `location` и `secondaryLocations[].location`, `content` — Markdown из `descriptionHtml` (HTML не экранирован: без `decodeHTML`), `workplace` — `workplaceType` или `null`, `expiresAt` — `null`. Вакансии с `isListed: false` не берутся.
- [ ] Зарплата — компонент `Salary` из `compensation.summaryComponents`, только при `shouldDisplayCompensationOnJobPostings`. Нет компонента, их несколько или `interval` не переводится в `salary_period` — поля зарплаты `null`, не ошибка.
- [ ] Сбои — `BoardFetchError`, как у Greenhouse.
- [ ] Миграция добавляет одну доску Ashby; CHECK `provider` уже допускает `ashby`. Доска отвечает по нормализованному `url` (нижний регистр), вакансий меньше 4 тыс. (один `INSERT`).
- [ ] Тест: разбор снятого ответа Ashby из `fixtures/`; скрытая зарплата и `isListed: false`, если их нет в снимке, — на объектах в тесте.
- [ ] `AGENTS.md` пакета: раздел «Ashby» в «Правилах», команды, зависимости; `pnpm check` зелёный.
