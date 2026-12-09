import { Db, geoAliases, geoCities, geoCountries } from '@job-market/database';
import type { GeoCityRow, GeoCountryRow } from '@job-market/database';
import { and, asc, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { ALIAS_COLUMNS, ALIAS_ORDER, loadRegions } from './geo-data.ts';
import type { AliasItem, RegionSummary } from './geo-data.ts';

export const CITIES_PAGE_SIZE = 100;

export type CityItem = Pick<
  GeoCityRow,
  'id' | 'name' | 'nameRu' | 'nameEn' | 'admin1Code' | 'population' | 'timezone'
> & { readonly archived: boolean };

export type CityPage = {
  readonly cities: readonly CityItem[];
  readonly total: number;
};

export type CountryDetails = CityPage & {
  readonly country: GeoCountryRow;
  readonly regions: readonly RegionSummary[];
  readonly allRegions: readonly RegionSummary[];
  readonly aliases: readonly AliasItem[];
};

export type CityDetails = {
  readonly city: Omit<GeoCityRow, 'archivedAt'> & {
    readonly archivedAt: string | null;
  };
  readonly country: Pick<GeoCountryRow, 'code' | 'nameRu'>;
  readonly aliases: readonly AliasItem[];
  readonly regions: readonly RegionSummary[];
};

export type CityFilter = {
  readonly page: number;
  readonly name: string;
};

const loadAliases = Effect.fn('loadAliases')(function* (
  place: Readonly<{ countryCode: string }> | Readonly<{ cityId: number }>,
) {
  const db = yield* Db;
  return yield* db
    .select(ALIAS_COLUMNS)
    .from(geoAliases)
    .where(
      'cityId' in place
        ? eq(geoAliases.cityId, place.cityId)
        : eq(geoAliases.countryCode, place.countryCode),
    )
    .orderBy(...ALIAS_ORDER);
});

function likePattern(name: string): string {
  return `%${name.replaceAll(/[%_\\]/gu, (char) => `\\${char}`)}%`;
}

const loadCities = Effect.fn('loadCities')(function* (
  code: string,
  { page, name }: CityFilter,
) {
  const db = yield* Db;
  const pattern = likePattern(name);
  const where = and(
    eq(geoCities.countryCode, code),
    name === ''
      ? undefined
      : or(
          ilike(geoCities.name, pattern),
          ilike(geoCities.nameRu, pattern),
          ilike(geoCities.nameEn, pattern),
        ),
  );
  const [rows, totals] = yield* Effect.all(
    [
      db
        .select({
          id: geoCities.id,
          name: geoCities.name,
          nameRu: geoCities.nameRu,
          nameEn: geoCities.nameEn,
          admin1Code: geoCities.admin1Code,
          population: geoCities.population,
          timezone: geoCities.timezone,
          archived: sql<boolean>`${geoCities.archivedAt} is not null`,
        })
        .from(geoCities)
        .where(where)
        .orderBy(desc(geoCities.population), asc(geoCities.id))
        .limit(CITIES_PAGE_SIZE)
        .offset((page - 1) * CITIES_PAGE_SIZE),
      db.select({ total: count() }).from(geoCities).where(where),
    ],
    { concurrency: 'unbounded' },
  );
  const cityPage: CityPage = { cities: rows, total: totals[0]?.total ?? 0 };
  return cityPage;
});

export const getCountry = Effect.fn('getCountry')(function* (
  code: string,
  filter: CityFilter,
) {
  const db = yield* Db;
  const [country] = yield* db
    .select()
    .from(geoCountries)
    .where(eq(geoCountries.code, code));
  if (country === undefined) return null;
  const [allRegions, aliases, cities] = yield* Effect.all(
    [
      loadRegions(),
      loadAliases({ countryCode: code }),
      loadCities(code, filter),
    ],
    { concurrency: 'unbounded' },
  );
  const details: CountryDetails = {
    ...cities,
    country,
    regions: allRegions.filter((region) =>
      region.countries.some((item) => item === code),
    ),
    allRegions,
    aliases,
  };
  return details;
});

export const getCity = Effect.fn('getCity')(function* (id: number) {
  const db = yield* Db;
  const [row] = yield* db
    .select({
      city: {
        id: geoCities.id,
        countryCode: geoCities.countryCode,
        admin1Code: geoCities.admin1Code,
        name: geoCities.name,
        nameEn: geoCities.nameEn,
        nameRu: geoCities.nameRu,
        lat: geoCities.lat,
        lng: geoCities.lng,
        population: geoCities.population,
        timezone: geoCities.timezone,
        archivedAt: sql<
          string | null
        >`to_json(${geoCities.archivedAt}) #>> '{}'`,
      },
      country: { code: geoCountries.code, nameRu: geoCountries.nameRu },
    })
    .from(geoCities)
    .innerJoin(geoCountries, eq(geoCountries.code, geoCities.countryCode))
    .where(eq(geoCities.id, id));
  if (row === undefined) return null;
  const [aliases, regions] = yield* Effect.all(
    [loadAliases({ cityId: id }), loadRegions()],
    { concurrency: 'unbounded' },
  );
  const details: CityDetails = {
    city: row.city,
    country: row.country,
    aliases,
    regions,
  };
  return details;
});
