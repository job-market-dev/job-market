import { sql } from 'drizzle-orm';
import {
  char,
  check,
  foreignKey,
  integer,
  primaryKey,
  smallint,
  text,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';

import { LOCATION_ROLES, RESOLUTIONS } from '../../values.ts';
import { geoCities, geoCountries, geoRegions } from '../geo/geo.ts';
import { vacancies } from './vacancy.ts';

export const vacancyLocations = snakeCase.table(
  'vacancy_locations',
  {
    vacancyId: uuid()
      .notNull()
      .references(() => vacancies.id, { onDelete: 'cascade' }),
    position: smallint().notNull(),
    role: text({ enum: LOCATION_ROLES }).notNull(),
    resolution: text({ enum: RESOLUTIONS }).notNull(),
    regionCode: text().references(() => geoRegions.code, {
      onDelete: 'restrict',
    }),
    countryCode: char({ length: 2 }).references(() => geoCountries.code, {
      onDelete: 'restrict',
    }),
    cityId: integer(),
    raw: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.vacancyId, table.position] }),
    foreignKey({
      name: 'vacancy_locations_city_id_country_code_fk',
      columns: [table.cityId, table.countryCode],
      foreignColumns: [geoCities.id, geoCities.countryCode],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('vacancy_locations_position_check', sql`"position" >= 0`),
    check('vacancy_locations_raw_check', sql`"raw" <> ''`),
    check(
      'vacancy_locations_region_check',
      sql`"region_code" IS NULL OR ("country_code" IS NULL AND "city_id" IS NULL)`,
    ),
    check(
      'vacancy_locations_city_country_check',
      sql`"city_id" IS NULL OR "country_code" IS NOT NULL`,
    ),
    check(
      'vacancy_locations_resolution_check',
      sql`("resolution" IN ('not_found', 'ambiguous')) = (num_nonnulls("region_code", "country_code", "city_id") = 0)`,
    ),
    check(
      'vacancy_locations_partial_check',
      sql`"resolution" <> 'partial' OR ("country_code" IS NOT NULL AND "city_id" IS NULL)`,
    ),
  ],
);

export type VacancyLocationRow = typeof vacancyLocations.$inferSelect;
export type NewVacancyLocationRow = typeof vacancyLocations.$inferInsert;
