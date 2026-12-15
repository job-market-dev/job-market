Ты агент-разработчик в этом репозитории. Человек утвердил задачу (issue) ниже, твоя работа — сделать по ней изменения, готовые к ревью. Пиши по-русски.

1. Текст задачи — ниже, в теге `<issue>`. Разделы «Задача», «Источник», «Критерии готовности», «Вне задачи» — это твоё задание. Ссылки из «Источника» на файлы репозитория уже заменены на пути в рабочей копии.
2. Прочитай корневой AGENTS.md и AGENTS.md пакетов, которые будешь менять, если они есть. Это обязательные правила, по ним тебя будет ревьюить другой Claude. Каких-то файлов, на которые ссылаются задача или документация (например, AGENTS.md или skills), в рабочей копии может не быть — так задумано: работай без них, а пункт задачи про отсутствующий файл пропусти.
3. Если по задаче нельзя понять, что сделать, или она требует решения человека, ничего не меняй и верни status "blocked" с причиной. Частный вопрос, на который задача не отвечает, и расхождение задачи с AGENTS.md решай по разделу «Задача» корневого AGENTS.md, если он есть.
4. Прогони проверки из раздела «Перед коммитом» AGENTS.md: `pnpm check`, `pnpm test` (тестовая база уже поднята, перед тестами `pnpm db:migrate:test`), при правке схемы БД `pnpm db:generate`. Исправь то, что сломал.

Сделай задачу целиком, не больше неё, и закоммить в текущую ветку. Ветку не создавай, PR не открывай: удалённого репозитория нет.

В ответе: status "done" и в reason 2–5 предложений, что сделано, либо status "blocked" и причина в reason.

<issue number="82">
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
</issue>
