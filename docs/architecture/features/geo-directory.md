# Гео-справочник

Пользователь открывает страницы `/geo` и видит регионы найма, страны, города, их предков и названия, а также ищет место по началу названия (`searchPlaces`).

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant U as Пользователь
  participant P as page /geo
  participant R as runGeoQuery
  participant S as searchPlaces
  participant DB as Db
  U->>+P: GET /geo, страница страны, региона или города
  alt код или id неверной формы
    P-->>U: 404
  else адрес верный
    P->>+R: запрос страницы, например getCountry(код)
    R->>+DB: SELECT geo_countries, geo_regions, geo_cities, geo_aliases, независимые параллельно
    DB-->>-R: строки справочника
    R-->>-P: данные, null или Error
    opt на /geo задан q
      P->>+R: поиск места
      R->>+S: searchPlaces(q, до 50)
      S->>+DB: SELECT geo_aliases WHERE normalized LIKE начало
      DB-->>-S: подходящие названия
      S-->>-R: подсказки или пусто при запросе короче 2 символов
      R-->>-P: подсказки или Error
    end
    alt места нет в базе, null
      P-->>U: 404
    else сбой запроса, Error
      P-->>U: Не удалось загрузить, сбой в логе
    else данные
      P-->>-U: итоги, таблицы, предки, названия, подсказки
    end
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`geo_countries`](../database.md#geo_countries) | читает | Страны: коды, названия, континент, население. |
| [`geo_regions`](../database.md#geo_regions) | читает | Регионы найма, включая архивные. |
| [`geo_region_countries`](../database.md#geo_region_countries) | читает | Состав регионов: по нему считаются предки и покрытие. |
| [`geo_cities`](../database.md#geo_cities) | читает | Города страны и страница города. |
| [`geo_aliases`](../database.md#geo_aliases) | читает | Названия места и поиск по началу названия. |

## Правила

- **Предки считаются по составу регионов из базы, а не по `REGIONS`.** У страны и города — только по действующим регионам; на странице региона к ним добавляется сам регион, даже архивный.
- **Неверный адрес — 404, а не ошибка.** Код страны приводится к верхнему регистру и проверяется `isCountryCode`, код региона — по форме `^[a-z][a-z_]*$`, id города — целое положительное число.
- **Города страны — по 100, от больших к меньшим, архивные тоже, с пометкой.** Фильтр `?city=` ищет часть `name`, `name_ru` или `name_en` без учёта регистра; `%`, `_` и `\` экранируются и ищутся буквально.
- **Поиск места — `searchPlaces` из `@job-market/geo/server`:** по началу названия, от двух символов, без архивных мест, до 50 подсказок.
- **Сбой итогов на `/geo` не отключает поиск.** Вместо итогов и таблиц — `LoadError`, а поиск идёт отдельным запросом.
- **Данные GeoNames — CC BY 4.0.** Подвал layout ссылается на GeoNames и лицензию на каждой странице раздела.

## Код

- `apps/web/src/app/geo` — страницы `/geo`, `/geo/countries/[code]`, `/geo/cities/[id]`, `/geo/regions/[code]`, их запросы и `runGeoQuery`.
- `packages/geo/src/search.ts` — `searchPlaces`, автодополнение места.
- `packages/geo/src/hierarchy.ts` — предки и покрытие мест.
- `packages/geo/src/format.ts` — название места для показа.
