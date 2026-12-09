import {
  Db,
  geoAliases,
  geoCities,
  geoCountries,
  geoRegionCountries,
  geoRegions,
} from '@job-market/database';
import type { GeoAliasRow, GeoCountryRow } from '@job-market/database';
import type { CountryCode } from '@job-market/geo';
import { asc, count, eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

export type GeoTotals = {
  readonly regions: number;
  readonly archivedRegions: number;
  readonly countries: number;
  readonly cities: number;
  readonly archivedCities: number;
  readonly aliases: number;
};

export type RegionSummary = {
  readonly code: string;
  readonly nameRu: string;
  readonly nameEn: string;
  readonly description: string;
  readonly archivedAt: string | null;
  readonly countries: readonly CountryCode[];
};

export type CountrySummary = Pick<
  GeoCountryRow,
  'code' | 'iso3' | 'continent' | 'nameRu' | 'nameEn' | 'population'
> & {
  readonly cities: number;
  readonly regions: readonly string[];
};

export type GeoOverview = {
  readonly totals: GeoTotals;
  readonly regions: readonly RegionSummary[];
  readonly countries: readonly CountrySummary[];
};

export type AliasItem = Pick<
  GeoAliasRow,
  'id' | 'alias' | 'normalized' | 'lang' | 'source'
>;

export type CountryItem = Pick<
  GeoCountryRow,
  'code' | 'nameRu' | 'nameEn' | 'population'
>;

export type RegionDetails = {
  readonly region: RegionSummary;
  readonly countries: readonly CountryItem[];
  readonly aliases: readonly AliasItem[];
  readonly allRegions: readonly RegionSummary[];
};

export const ALIAS_COLUMNS = {
  id: geoAliases.id,
  alias: geoAliases.alias,
  normalized: geoAliases.normalized,
  lang: geoAliases.lang,
  source: geoAliases.source,
};

export const ALIAS_ORDER = [
  asc(geoAliases.source),
  asc(geoAliases.lang),
  asc(geoAliases.alias),
];

const loadTotals = Effect.fn('loadTotals')(function* () {
  const db = yield* Db;
  const [regions, countries, cities, aliases] = yield* Effect.all(
    [
      db
        .select({
          total: count(),
          archived: count(geoRegions.archivedAt),
        })
        .from(geoRegions),
      db.select({ total: count() }).from(geoCountries),
      db
        .select({
          total: count(),
          archived: count(geoCities.archivedAt),
        })
        .from(geoCities),
      db.select({ total: count() }).from(geoAliases),
    ],
    { concurrency: 'unbounded' },
  );
  const totals: GeoTotals = {
    regions: regions[0]?.total ?? 0,
    archivedRegions: regions[0]?.archived ?? 0,
    countries: countries[0]?.total ?? 0,
    cities: cities[0]?.total ?? 0,
    archivedCities: cities[0]?.archived ?? 0,
    aliases: aliases[0]?.total ?? 0,
  };
  return totals;
});

export const loadRegions = Effect.fn('loadRegions')(function* () {
  const db = yield* Db;
  const member = geoRegionCountries.countryCode;
  const rows = yield* db
    .select({
      code: geoRegions.code,
      nameEn: geoRegions.nameEn,
      nameRu: geoRegions.nameRu,
      description: geoRegions.description,
      archivedAt: sql<
        string | null
      >`to_json(${geoRegions.archivedAt}) #>> '{}'`,
      countries: sql<
        readonly CountryCode[]
      >`coalesce(array_agg(${member} order by ${member}) filter (where ${member} is not null), '{}')`,
    })
    .from(geoRegions)
    .leftJoin(
      geoRegionCountries,
      eq(geoRegionCountries.regionCode, geoRegions.code),
    )
    .groupBy(geoRegions.code);
  const regions: readonly RegionSummary[] = rows.toSorted(
    (a, b) =>
      Number(a.archivedAt !== null) - Number(b.archivedAt !== null) ||
      a.countries.length - b.countries.length ||
      a.code.localeCompare(b.code),
  );
  return regions;
});

const loadCountries = Effect.fn('loadCountries')(function* () {
  const db = yield* Db;
  return yield* db
    .select({
      code: geoCountries.code,
      iso3: geoCountries.iso3,
      continent: geoCountries.continent,
      nameRu: geoCountries.nameRu,
      nameEn: geoCountries.nameEn,
      population: geoCountries.population,
      cities:
        sql<number>`(select count(*) from ${geoCities} where ${geoCities.countryCode} = ${geoCountries.code} and ${geoCities.archivedAt} is null)`.mapWith(
          Number,
        ),
    })
    .from(geoCountries)
    .orderBy(asc(geoCountries.nameRu));
});

export const getOverview = Effect.fn('getOverview')(function* () {
  const [totals, regions, countries] = yield* Effect.all(
    [loadTotals(), loadRegions(), loadCountries()],
    { concurrency: 'unbounded' },
  );
  function regionCodesOf(code: string): readonly string[] {
    return regions
      .filter((region) => region.countries.some((country) => country === code))
      .map((region) => region.code);
  }
  const overview: GeoOverview = {
    totals,
    regions,
    countries: countries.map((country): CountrySummary =>
      Object.assign(country, { regions: regionCodesOf(country.code) }),
    ),
  };
  return overview;
});

export const getRegion = Effect.fn('getRegion')(function* (code: string) {
  const db = yield* Db;
  const allRegions = yield* loadRegions();
  const region = allRegions.find((item) => item.code === code);
  if (region === undefined) return null;
  const [countries, aliases] = yield* Effect.all(
    [
      db
        .select({
          code: geoCountries.code,
          nameRu: geoCountries.nameRu,
          nameEn: geoCountries.nameEn,
          population: geoCountries.population,
        })
        .from(geoRegionCountries)
        .innerJoin(
          geoCountries,
          eq(geoCountries.code, geoRegionCountries.countryCode),
        )
        .where(eq(geoRegionCountries.regionCode, code))
        .orderBy(asc(geoCountries.nameRu)),
      db
        .select(ALIAS_COLUMNS)
        .from(geoAliases)
        .where(eq(geoAliases.regionCode, code))
        .orderBy(...ALIAS_ORDER),
    ],
    { concurrency: 'unbounded' },
  );
  const details: RegionDetails = { region, countries, aliases, allRegions };
  return details;
});
