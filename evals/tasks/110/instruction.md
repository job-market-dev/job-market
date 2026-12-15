# Считать зарплату вакансии в USD в месяц

### Задача

Фильтр зарплаты работает по `salary_month_min_usd`/`salary_month_max_usd`, а они пока пустые. Нужно: таблица `currency_rates` по документу, ежедневный крон кладёт в неё курсы валют к USD из публичного API без ключа (какого — выбрать в PR), а `VacancyStore.save` считает вилку в USD в месяц по формуле документа. Курс — последний загруженный на дату записи или раньше; у USD курс 1 без таблицы. Вакансия без курса своей валюты получает NULL.

Зависит от задачи, которая заводит `@job-market/vacancies` с `VacancyStore.save`: сейчас их в коде нет.

### Источник

- `salary_month_*_usd` (коэффициенты периодов), `currency_rates`: [ingestion-schema/README.md](docs/architecture/ingestion-schema/README.md).
- `VacancyStore`: [api-boards-services/README.md](docs/architecture/api-boards-services/README.md).

### Критерии готовности

- [ ] Таблица и миграция `currency_rates` в `@job-market/database`.
- [ ] Крон в `apps/web/vercel.json` раз в сутки upsert-ит курсы по `(date, currency)`, повторный запуск за день не плодит строк; доступ к роуту — как у `/api/cron/api-boards` (`CRON_SECRET`). Загрузка курсов — сервис со слоем, ответ API разбирает `Schema`.
- [ ] Сбой загрузки пишется в лог, роут отвечает 500, прежние курсы остаются.
- [ ] `save` заполняет `salary_month_*_usd` для всех периодов (месяц — ×1); без курса — NULL обе, без границы — NULL у неё.
- [ ] Тесты: пересчёт на чистой функции (каждый период, одна граница, нет курса, USD); выбор последнего курса не позже даты — на тестовой базе; разбор снятого ответа API из `fixtures/`.
- [ ] `AGENTS.md` пакетов и `apps/web/AGENTS.md` обновлены; `pnpm check` зелёный.

### Вне задачи

- Пересчёт уже записанных вакансий при смене курса.
- Чистка старых строк `currency_rates`.

### Интерфейс

- `VacancyStore.save` в коде — уже существующая `saveVacancy(draft: VacancyDraft)` из `@job-market/vacancies`: вилку в USD считает она.
- Проверка читает таблицы через сервис `Db` из `@job-market/database`.
- Путь крон-роута курсов в `apps/web/vercel.json` содержит слово `currency` или `rates` (например, `/api/cron/currency-rates`); обработчик — `GET` в `apps/web/src/app/<путь>/route.ts`.
