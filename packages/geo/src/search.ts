import {
  Db,
  geoAliases,
  geoCities,
  geoCountries,
  geoRegions,
} from '@job-market/database';
import { and, asc, desc, eq, isNull, like } from 'drizzle-orm';
import { Effect } from 'effect';

import { formatPlace } from './format.ts';
import type { CityNames, Locale } from './format.ts';
import { isCountryCode } from './generated/countries.ts';
import { normalizeName } from './normalize.ts';
import type { Place } from './place.ts';

export type SearchOptions = {
  readonly locale: Locale;
  readonly limit: number;
};

export type PlaceSuggestion = {
  readonly place: Place;
  readonly label: string;
  readonly city: CityNames | null;
  readonly population: number | null;
};

const MIN_QUERY_LENGTH = 2;

export const searchPlaces = Effect.fn('searchPlaces')(function* (
  query: string,
  { locale, limit }: SearchOptions,
) {
  const prefix = normalizeName(query);
  if (prefix.length < MIN_QUERY_LENGTH || limit <= 0) return [];
  const db = yield* Db;
  const rows = yield* db
    .selectDistinct({
      countryCode: geoAliases.countryCode,
      regionCode: geoAliases.regionCode,
      cityId: geoAliases.cityId,
      cityCountryCode: geoCities.countryCode,
      cityPopulation: geoCities.population,
      countryPopulation: geoCountries.population,
      name: geoCities.name,
      nameRu: geoCities.nameRu,
      nameEn: geoCities.nameEn,
    })
    .from(geoAliases)
    .leftJoin(geoCities, eq(geoCities.id, geoAliases.cityId))
    .leftJoin(geoRegions, eq(geoRegions.code, geoAliases.regionCode))
    .leftJoin(geoCountries, eq(geoCountries.code, geoAliases.countryCode))
    .where(
      and(
        like(geoAliases.normalized, `${prefix}%`),
        isNull(geoCities.archivedAt),
        isNull(geoRegions.archivedAt),
      ),
    )
    .orderBy(
      desc(geoCities.population),
      asc(geoAliases.regionCode),
      desc(geoCountries.population),
      asc(geoAliases.cityId),
    )
    .limit(limit);
  return rows.flatMap((row) => toSuggestions(row, locale));
});

type SuggestionRow = {
  readonly countryCode: string | null;
  readonly regionCode: string | null;
  readonly cityId: number | null;
  readonly cityCountryCode: string | null;
  readonly cityPopulation: number | null;
  readonly countryPopulation: number | null;
  readonly name: string | null;
  readonly nameRu: string | null;
  readonly nameEn: string | null;
};

function toSuggestions(row: SuggestionRow, locale: Locale): PlaceSuggestion[] {
  if (row.regionCode !== null) {
    const place: Place = { kind: 'region', code: row.regionCode };
    return [
      {
        place,
        label: formatPlace(place, locale),
        city: null,
        population: null,
      },
    ];
  }
  if (row.countryCode !== null && isCountryCode(row.countryCode)) {
    const place: Place = { kind: 'country', code: row.countryCode };
    return [
      {
        place,
        label: formatPlace(place, locale),
        city: null,
        population: row.countryPopulation,
      },
    ];
  }
  if (
    row.cityId !== null &&
    row.cityCountryCode !== null &&
    isCountryCode(row.cityCountryCode) &&
    row.name !== null
  ) {
    const place: Place = {
      kind: 'city',
      id: row.cityId,
      countryCode: row.cityCountryCode,
    };
    const city: CityNames = {
      name: row.name,
      nameRu: row.nameRu,
      nameEn: row.nameEn,
    };
    return [
      {
        place,
        label: formatPlace(place, locale, city),
        city,
        population: row.cityPopulation,
      },
    ];
  }
  return [];
}
