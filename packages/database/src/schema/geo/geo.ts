import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  doublePrecision,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  unique,
  snakeCase,
} from 'drizzle-orm/pg-core';

import { GEO_ALIAS_SOURCES } from '../../values.ts';

export const geoCountries = snakeCase.table(
  'geo_countries',
  {
    code: char({ length: 2 }).primaryKey(),
    iso3: char({ length: 3 }).notNull().unique('geo_countries_iso3_unique'),
    geonameId: integer().notNull().unique('geo_countries_geoname_id_unique'),
    continent: char({ length: 2 }).notNull(),
    nameEn: text().notNull(),
    nameRu: text().notNull(),
    population: bigint({ mode: 'number' }).notNull(),
  },
  () => [check('geo_countries_code_check', sql`"code" ~ '^[A-Z]{2}$'`)],
);

export const geoRegions = snakeCase.table(
  'geo_regions',
  {
    code: text().primaryKey(),
    nameEn: text().notNull(),
    nameRu: text().notNull(),
    description: text().notNull(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  () => [check('geo_regions_code_check', sql`"code" ~ '^[a-z][a-z_]*$'`)],
);

export const geoRegionCountries = snakeCase.table(
  'geo_region_countries',
  {
    regionCode: text()
      .notNull()
      .references(() => geoRegions.code, { onDelete: 'cascade' }),
    countryCode: char({ length: 2 })
      .notNull()
      .references(() => geoCountries.code, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.regionCode, table.countryCode] }),
    index('geo_region_countries_country_code_index').on(table.countryCode),
  ],
);

export const geoCities = snakeCase.table(
  'geo_cities',
  {
    id: integer().primaryKey(),
    countryCode: char({ length: 2 })
      .notNull()
      .references(() => geoCountries.code, { onDelete: 'restrict' }),
    admin1Code: text(),
    name: text().notNull(),
    nameEn: text(),
    nameRu: text(),
    lat: doublePrecision().notNull(),
    lng: doublePrecision().notNull(),
    population: integer().notNull(),
    timezone: text().notNull(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    check('geo_cities_population_check', sql`"population" >= 0`),
    unique('geo_cities_id_country_code_unique').on(table.id, table.countryCode),
    index('geo_cities_country_code_population_index')
      .on(table.countryCode, table.population.desc())
      .where(sql`"archived_at" IS NULL`),
  ],
);

export const geoAliases = snakeCase.table(
  'geo_aliases',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    normalized: text().notNull(),
    alias: text().notNull(),
    lang: text(),
    source: text({ enum: GEO_ALIAS_SOURCES }).notNull(),
    countryCode: char({ length: 2 }).references(() => geoCountries.code, {
      onDelete: 'restrict',
    }),
    regionCode: text().references(() => geoRegions.code, {
      onDelete: 'cascade',
    }),
    cityId: integer().references(() => geoCities.id, { onDelete: 'restrict' }),
  },
  (table) => [
    check(
      'geo_aliases_one_place_check',
      sql`num_nonnulls("country_code", "region_code", "city_id") = 1`,
    ),
    check('geo_aliases_source_check', sql`"source" IN ('geonames', 'manual')`),
    check(
      'geo_aliases_region_manual_check',
      sql`"source" = 'manual' OR "region_code" IS NULL`,
    ),
    unique('geo_aliases_source_normalized_place_unique')
      .on(
        table.source,
        table.normalized,
        table.countryCode,
        table.regionCode,
        table.cityId,
      )
      .nullsNotDistinct(),
    index('geo_aliases_normalized_index').on(table.normalized),
    index('geo_aliases_normalized_trgm_index').using(
      'gin',
      table.normalized.op('gin_trgm_ops'),
    ),
  ],
);

export type GeoCountryRow = typeof geoCountries.$inferSelect;
export type NewGeoCountryRow = typeof geoCountries.$inferInsert;
export type GeoRegionRow = typeof geoRegions.$inferSelect;
export type NewGeoRegionRow = typeof geoRegions.$inferInsert;
export type GeoRegionCountryRow = typeof geoRegionCountries.$inferSelect;
export type NewGeoRegionCountryRow = typeof geoRegionCountries.$inferInsert;
export type GeoCityRow = typeof geoCities.$inferSelect;
export type NewGeoCityRow = typeof geoCities.$inferInsert;
export type GeoAliasRow = typeof geoAliases.$inferSelect;
export type NewGeoAliasRow = typeof geoAliases.$inferInsert;
