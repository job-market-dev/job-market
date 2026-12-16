import { describeTable } from '../../describe-table.ts';
import {
  geoAliases,
  geoCities,
  geoCountries,
  geoRegionCountries,
  geoRegions,
} from './geo.ts';

export const geoDescriptions = [
  describeTable(geoCountries, {
    table:
      'Страна гео-справочника: строка `countryInfo` GeoNames. Пишет только миграция `geo:build`.',
    columns: {
      code: 'Код страны ISO 3166-1 alpha-2: `DE`.',
      iso3: 'Код страны ISO 3166-1 alpha-3: `DEU`.',
      geonameId: 'Id страны в GeoNames.',
      continent: 'Код континента GeoNames: `EU`, `AS`.',
      nameEn: 'Название на английском из `Intl.DisplayNames`.',
      nameRu: 'Название на русском из `Intl.DisplayNames`.',
      population: 'Население по GeoNames.',
    },
    constraints: {
      geo_countries_iso3_unique: 'Код alpha-3 у одной страны.',
      geo_countries_geoname_id_unique: 'Id GeoNames у одной страны.',
      geo_countries_code_check: 'Код — две заглавные латинские буквы.',
    },
  }),
  describeTable(geoRegions, {
    table:
      'Регион найма из нескольких стран: «ЕС», «DACH». Задаёт `packages/geo/src/regions.ts`.',
    columns: {
      code: 'Код региона: `eu`, `dach`.',
      nameEn: 'Название на английском.',
      nameRu: 'Название на русском.',
      description:
        'Одна-две фразы о том, что считается регионом; показывает гео-админка.',
      archivedAt:
        'Когда регион пропал из `regions.ts`. Регион не удаляется, а архивируется: ссылки на него не начинают указывать на другое.',
    },
    constraints: {
      geo_regions_code_check:
        'Код — строчные латинские буквы и `_`, первой идёт буква.',
    },
  }),
  describeTable(geoRegionCountries, {
    table: 'Страна в составе региона найма.',
    columns: {
      regionCode: 'Регион; удаление региона удаляет его состав.',
      countryCode: 'Страна региона.',
    },
    constraints: {
      geo_region_countries_country_code_index:
        'Регионы страны и проверка ссылки при удалении страны.',
    },
  }),
  describeTable(geoCities, {
    table:
      'Город гео-справочника: строка `cities15000` GeoNames (от 15 000 жителей или столица).',
    columns: {
      id: 'Id города в GeoNames.',
      countryCode: 'Страна города.',
      admin1Code: 'Код административной единицы первого уровня в GeoNames.',
      name: 'Название из GeoNames, обычно на местном языке в латинице.',
      nameEn:
        'Название на английском для показа; NULL, если совпадает с `name` или его нет.',
      nameRu: 'Название на русском для показа; NULL, если его нет.',
      lat: 'Широта.',
      lng: 'Долгота.',
      population: 'Население по GeoNames.',
      timezone: 'Часовой пояс IANA: `Europe/Berlin`.',
      archivedAt:
        'Когда город пропал из GeoNames. Город не удаляется, а архивируется: id остаётся за ним.',
    },
    constraints: {
      geo_cities_population_check: 'Население не отрицательное.',
      geo_cities_id_country_code_unique:
        'Цель составной ссылки `vacancy_locations (city_id, country_code)`: страна места совпадает со страной города.',
      geo_cities_country_code_population_index:
        'Неархивные города страны по убыванию населения: выбор города при разборе и автодополнение.',
    },
  }),
  describeTable(geoAliases, {
    table:
      'Написание места, по которому его узнают в тексте: «Питер», «UK», «EU». Ссылается ровно на одно место — страну, регион или город.',
    columns: {
      id: 'Id названия.',
      normalized:
        'Название после `normalizeName` из `@job-market/geo`; с ним сравнивают разбор и поиск.',
      alias: 'Название как в источнике.',
      lang: 'Язык названия: `ru`, `en`, `abbr` или язык страны; NULL — основное название места или его код.',
      source:
        'Откуда название: `geonames` — дамп GeoNames, `manual` — ручные названия и регионы.',
      countryCode: 'Страна, если название — страны.',
      regionCode:
        'Регион, если название — региона; удаление региона удаляет его названия.',
      cityId: 'Город, если название — города.',
    },
    constraints: {
      geo_aliases_one_place_check: 'Название ссылается ровно на одно место.',
      geo_aliases_source_check:
        'Только известные источники (`GEO_ALIAS_SOURCES`).',
      geo_aliases_region_manual_check:
        'Названия регионов только ручные: регионов в GeoNames нет.',
      geo_aliases_source_normalized_place_unique:
        'Одно название места из одного источника — одна строка; `NULLS NOT DISTINCT`, потому что два из трёх столбцов места всегда NULL.',
      geo_aliases_normalized_index: 'Точный поиск по названию при разборе.',
      geo_aliases_normalized_trgm_index:
        'Поиск по началу названия (`LIKE`) в автодополнении.',
    },
  }),
];
