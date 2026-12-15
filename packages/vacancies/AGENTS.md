# `@job-market/vacancies`

Задаёт контракт полей вакансии, который заполняют экстракторы, отдаёт листья дерева профессий для промпта, сводит места вакансии к гео-справочнику, записывает вакансию в `vacancies` с вилкой в USD за месяц и её места в `vacancy_locations` и загружает курсы валют в `currency_rates`.

## Граница

| Отвечает                                                               | Не отвечает (кто отвечает)                                                         |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| контракт `VacancyFields`: поля и описания для промпта                  | вызов модели и промпт домена — экстрактор домена (`@job-market/api-boards`)        |
| справочники значений как `Schema`                                      | сами значения, таблица `vacancies` и её `CHECK` — `@job-market/database`           |
| нормализация зарплаты модели (`normalizeSalary`)                       | какие поля источник даёт готовыми и откуда берётся зарплата — экстрактор домена    |
| запись строки `vacancies`: `fingerprint`, `search_vector`, профессия   | связь строки источника с вакансией и транзакция вокруг записи — пайплайн источника |
| перевод мест модели (`PlaceWords`) в строки `vacancy_locations`        | разбор названия места и справочник — `@job-market/geo`                             |
| листья дерева профессий и сверка выбора модели с деревом               | таблица `occupations` и её наполнение — `@job-market/database`                     |
| курсы валют к USD: загрузка, запись в `currency_rates`, пересчёт вилки | расписание загрузки и доступ к крону — `apps/web`                                  |

`saveVacancy` не открывает транзакцию: связь строки источника с вакансией — запрос вызывающего, и он оборачивает запись вакансии, её мест и связь в свою `db.transaction`. Транзакция `@effect/sql` привязана к файберу, поэтому `yield* Db` внутри `saveVacancy` пишет в неё.

## API

| Что                                                                                                                                                             | Зачем / контракт                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VacancyFields`                                                                                                                                                 | `Schema` полей вакансии, которые пишет `saveVacancy`; у полей аннотация `description` — текст для промпта                                                                                                                         |
| `PlaceWords`                                                                                                                                                    | место словами текста: `raw`, `country`, `city`, `region` (регион найма: «EU», «DACH»; «Worldwide» — откуда угодно), `remote`; поле `places` в `VacancyFields`                                                                     |
| `Seniority`, `Workplace`, `WorkHours`, `ContractType`, `HiringParty`, `SalaryPeriod`, `LanguageLevel`, `Salary`                                                 | справочники значений (`Schema.Literals` из констант `@job-market/database/values`) и схема вилки                                                                                                                                  |
| `normalizeSalary(salary)` → `Salary` или `undefined`                                                                                                            | чистая функция: вилка модели с проверенными границами и валютой; `undefined` — бессмыслица, вакансия остаётся без зарплаты                                                                                                        |
| `locatePlaces(places)` → `Effect<LocatedPlaces, GeoError, Db>`                                                                                                  | сводит `PlaceWords[]` к справочнику одним вызовом `resolvePlaces`: строки `vacancy_locations` без `vacancyId`, `isRemoteFromAnywhere` и `raws` для `vacancies.locations`                                                          |
| `GeoError`                                                                                                                                                      | сбой запроса к гео-справочнику, исходная ошибка — в `cause`. Ненайденное место — не ошибка                                                                                                                                        |
| `saveVacancy(draft)` → `Effect<string, EffectDrizzleQueryError, Db>`                                                                                            | вставляет вакансию, заменяет её строки `vacancy_locations`, пишет `salary_month_*_usd` по курсу на день записи и возвращает её id. Ошибка запроса drizzle приходит как есть                                                       |
| `loadOccupationLeaves()` → `Effect<readonly OccupationLeaf[], EffectDrizzleQueryError, Db>`                                                                     | листья дерева профессий для промпта: `id`, `path` — названия узлов от ребёнка `root` до листа, `description`; порядок — по пути                                                                                                   |
| `OccupationLeaf`                                                                                                                                                | тип листа                                                                                                                                                                                                                         |
| `CurrencyRateFetcher.layer` / `CurrencyRateFetcher.layerWithoutDependencies`                                                                                    | сервис загрузки курсов: `fetchUsdRates()` → `Effect<{ date, rates: { currency, usdRate }[] }, HttpClientError \| SchemaError \| TimeoutError>`. `layer` ставит `FetchHttpClient`, `layerWithoutDependencies` требует `HttpClient` |
| `refreshCurrencyRates()` → `Effect<{ date, currencies }, HttpClientError \| SchemaError \| TimeoutError \| EffectDrizzleQueryError, CurrencyRateFetcher \| Db>` | загружает курсы и upsert-ит их в `currency_rates` по `(date, currency)`; ошибки загрузки и запроса приходят как есть, при сбое таблица не меняется                                                                                |
| `VacancyDraft`                                                                                                                                                  | вход `saveVacancy`: `VacancyFields` и то, что даёт источник: ссылка, название, даты, `companyId`, места `LocatedPlaces` из `locatePlaces`, `salarySource`, исходное описание для поиска                                           |

## Правила

- **`VacancyFields` ограничивает значения так же, как `CHECK` таблицы `vacancies`.** Язык и коды языков — две строчные буквы ISO 639-1, опыт — целое от 0 до 30, перечисления — константы `values.ts`. Ответ модели за этими пределами не проходит схему и становится ошибкой извлечения, а не ошибкой базы при записи.
- **Пределы поля, которых нет в JSON-схеме запроса, повторены в его описании.** Кодек structured outputs (`toCodecAnthropic` из `effect/ai`) убирает из запроса ограничения, которые Anthropic не принимает, и проверяет их только при разборе ответа: модель узнаёт про «0–30» и «две буквы» из `description`.
- **Язык кандидата без уровня в `languages` не попадает.** `VacancyLanguage.level` в базе обязателен; описание поля просит модель не включать такой язык, а не угадывать уровень.
- **`normalizeSalary` оставляет вилку, только если в ней есть смысл.** Граница не больше нуля или не число становится `null`; без обеих границ, с `min` больше `max` или с валютой не из трёх латинских букв — `undefined`. Валюта приводится к верхнему регистру, пустой `raw` — к `null`. Сумма без валюты не сравнима с другими, поэтому такую вилку не пишем.
- **`fingerprint` — SHA-256 от JSON-массива `[компания, название]`,** оба нормализованы: NFKC, нижний регистр, всё, что не буква и не цифра, — один пробел, пробелы по краям убраны. Стран в хеше пока нет.
- **`salary_month_*_usd` = граница × месяцев в периоде × курс** (`salaryMonthUsd`): час — 173, день — 21, неделя — 4,33, месяц — 1, год — 1/12 (`docs/architecture/ingestion-schema/README.md`). Без границы — `NULL` у неё; без курса валюты, без периода или без зарплаты — `NULL` обе.
- **Курс — последний в `currency_rates` на день записи (UTC) или раньше** (`latestUsdRate`). У USD курс 1 без запроса к таблице. Так вакансия, записанная до первой загрузки за день или после сбоя загрузки, получает прошлый курс, а не `NULL`.
- **Курсы берутся из [fawazahmed0/currency-api](https://github.com/fawazahmed0/exchange-api)** (`cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json`): без ключа, лицензия CC0, около 290 трёхбуквенных кодов, включая валюты Латинской Америки. API отдаёт единиц валюты за 1 USD, в таблицу пишется обратное — USD за единицу. Берутся только коды из трёх латинских букв (код приводится к верхнему регистру) с курсом больше нуля: остальное — криптовалюты с длинными тикерами, их `CHECK` таблицы не примет. Дата строки — поле `date` ответа, поэтому повторная загрузка за тот же день обновляет строки, а не добавляет.
- **`search_vector` строится при вставке словарями `russian` и `english` сразу.** Вес A — название, B — компания, C — `summary`, обязанности, требования и условия, D — исходное описание источника (`sourceDescription`). Навыков у вакансии нет, поэтому вес B держит компанию.
- **Лист дерева профессий — неархивный узел без неархивных детей; `root` листом не бывает.** Правило — чистая функция `occupationLeavesOf` над строками `occupations` (`src/occupation-catalog.ts`).
- **Профессия вакансии — выбор модели, сверенный с деревом.** `saveVacancy` загружает дерево и зовёт чистую `resolvedOccupationId`: лист остаётся, а `null`, не лист, архивный узел, `root` и неизвестный id становятся `root` («отнести некуда»). `suggested_occupation` — слова модели из `VacancyFields.suggestedOccupation` как есть: их пишут, когда подходящего листа нет.
- **`VacancyFields.occupationId` — строка, а не перечисление листьев:** дерево лежит в базе, а схема — константа модуля. Выбор вне дерева не ошибка извлечения, а `root` при записи.
- **Место — строка `vacancy_locations` по итогу `resolvePlaces`.** `resolution` — `resolved` или `partial` со ссылкой на найденное (город — `city_id` и `country_code`, страна — `country_code`, регион — только `region_code`), а у нераспознанного — причина `not_found` или `ambiguous` и только `raw`. `role` — `hiring` у места с `remote`, иначе `office`. `position` — номер места в `places`, поэтому у пропущенных мест в нумерации дыра.
- **«Откуда угодно» строки не даёт, а ставит `is_remote_from_anywhere = true`:** CHECK-и `vacancy_locations` не позволяют записать его ни распознанным, ни нераспознанным. `vacancies.locations` — `raw` мест по порядку, включая «откуда угодно».
- **Место с пустым (из одних пробелов) `raw` пропускается целиком:** ни строки, ни `raw` в `vacancies.locations` — CHECK `raw <> ''`.
- **`resolvePlaces` ищет регион только в поле `region`,** поэтому у `PlaceWords` есть `region`, и его описание просит модель класть туда регион найма, а не страну.

## Эджкейсы

- **`search_vector` не читается `select()` без списка столбцов.** Драйвер получает `tsvector` в бинарном виде и не может его разобрать (`PgTypesCodecError`): запрос выбирает нужные столбцы явно.

## Ограничения

Запись — минимальная версия `VacancyStore.save` из `docs/architecture/api-boards-services/README.md`:

- **Только вставка.** Обновления вакансии по изменённой строке источника и закрытия (`close`) нет.
- **Нет навыков и дублей.** `vacancy_skills` не пишется, `duplicate_of_id` — `NULL`.
- **Вилка в USD не пересчитывается при смене курса:** её считают один раз при записи. Старые строки `currency_rates` не удаляются.
- **Нет нормализации текста для поиска** (`c++` → `cpp`, `react.js` → `react`, `docs/architecture/ingestion-schema/README.md`, раздел «Поиск»): вектор строится из текста как есть.
- **`saveVacancy` и `locatePlaces` — функции, а не сервисы `VacancyStore` и `VacancyLocator`, а `loadOccupationLeaves` и сверка профессии — функции, а не сервис `OccupationCatalog`:** они ходят только в базу (корневой `AGENTS.md`, раздел «Effect»).
- **Места заменяет `replaceVacancyLocations`** (удаляет строки вакансии и вставляет новые); вставка новой вакансии зовёт её, а обновления вакансии пока нет.

## Зависимости

- Использует: `@job-market/database` (`vacancies`, `vacancy_locations`, `occupations`, `currencyRates`, `Db`, значения перечислений), `@job-market/geo` (`resolvePlaces` из `./server`); внешние: `effect` (`Schema`, `HttpClient`), `drizzle-orm` (запросы, `search_vector`), fawazahmed0/currency-api (курсы).
- Используют: `@job-market/api-boards` (`VacancyFields` в схеме ответа модели, `normalizeSalary`, `locatePlaces`, `saveVacancy`, `loadOccupationLeaves` для промпта), `apps/web` (`refreshCurrencyRates` и `CurrencyRateFetcher.layer` в кроне курсов).

## Команды

| Команда                                    | Что делает                                                                                                                                                                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @job-market/vacancies test` | `normalizeSalary`, `fingerprint`, `salaryMonthUsd`, листья и сверка профессии на чистых данных, разбор снятого ответа API курсов (`fixtures/currency-api-usd.json`); веса `search_vector`, выбор курса и перевод мест в строки на тестовой базе со справочником |

Тесты на базе — да: тесты `saveVacancy` и `locatePlaces` (пишут вакансии без компании) и `latestUsdRate` (пишет курсы валют `XQA` и `XQB`) работают внутри `runInRolledBackTransaction` из `src/db.test-utils.ts`: транзакция `PgClient.withTransaction` откатывается в конце теста, даже если он упал. Справочник `geo_*` в тестовую базу кладут миграции. Черновик вакансии для тестов — `vacancyDraft` в `src/vacancy.test-utils.ts`.
