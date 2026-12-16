# Сводить места вакансии к гео-справочнику

### Задача

Места вакансии сейчас хранятся только текстом. Нужно сводить места, которые вернула модель (`PlaceWords`), к гео-справочнику: `VacancyLocator.locate` даёт строки `vacancy_locations` и `is_remote_from_anywhere`, `VacancyStore.save` пишет их той же транзакцией. После мержа у новых вакансий есть страны, города и регионы для фильтра.

Делается после #77: он заводит `@job-market/vacancies` и `VacancyStore.save`. Таблицы `vacancy_locations` в `@job-market/database` нет — она заводится миграцией по документу схемы. Разбор места не копируется: `VacancyLocator` зовёт `resolvePlaces` из `@job-market/geo/server` одной пачкой на вакансию и переводит итог в строки.

В `PlaceWords` сейчас нет региона: только `country`, `city`, `remote`. А `resolvePlaces` ищет регионы (`eu`, `dach`, `latam`…) только в поле `region`. Поэтому «Remote — EU» сейчас станет `not_found`. Задача добавляет в `PlaceWords` поле `region: string | null` — регион найма словами, как в тексте вакансии («EU», «Европа», «DACH»). Модель заполняет его, когда место — регион, а не страна или город; `VacancyLocator` передаёт его в `resolvePlaces` вместе с `country` и `city`.

### Источник

- `VacancyLocator`, `PlaceWords`: [api-boards-services/README.md](docs/architecture/api-boards-services/README.md), [api/vacancies.ts](docs/architecture/api-boards-services/api/vacancies.ts).
- Таблица `vacancy_locations`, столбцы `vacancies.locations` и `is_remote_from_anywhere`: [ingestion-schema/README.md](docs/architecture/ingestion-schema/README.md).
- Разбор мест: `packages/geo/src/resolve.ts`, правила — `packages/geo/AGENTS.md`.

### Критерии готовности

- [ ] Новая вакансия получает строки `vacancy_locations`: `resolution` — `resolved`, `partial`, `not_found` или `ambiguous` по итогу `resolvePlaces`; нераспознанное место — только `raw`, без ссылок; `role` — `hiring` у места с `remote`, иначе `office`.
- [ ] В `PlaceWords` есть `region: string | null`, его описание для модели объясняет, что туда кладут регион найма («EU», «DACH»), а не страну. Место с `region: "EU"` даёт строку с `region_code = 'eu'` без страны и города.
- [ ] `position` — номер места в `places`; «откуда угодно» строки не даёт, а даёт `is_remote_from_anywhere = true`. Место с пустым `raw` пропускается.
- [ ] `vacancies.locations` — `raw` мест по порядку, включая «откуда угодно».
- [ ] Повторный `save` той же вакансии заменяет её места, а не дописывает.
- [ ] Сбой запроса к справочнику — `GeoError` с исходной ошибкой в `cause`; ненайденное место — не ошибка.
- [ ] Тесты на тестовой базе со справочником проверяют перевод в строки: страна, город со страной, регион, страна без города (`partial`), не найдено, неоднозначно, «откуда угодно», замена мест при повторном `save`. Правила самого `resolvePlaces` заново не тестируются.
- [ ] `AGENTS.md` пакетов обновлены; `pnpm check` зелёный.

### Вне задачи

- Переразбор уже записанных вакансий.
- Пополнение гео-справочника и алиасов.
- Фильтр по местам на сайте.
