import { Db, geoCities, vacancyLocations } from '@job-market/db';
import type { LocationRole, Resolution } from '@job-market/db/values';
import { formatPlace, isCountryCode } from '@job-market/geo';
import { asc, eq, inArray } from 'drizzle-orm';
import { Effect } from 'effect';

export type VacancyPlace = {
  readonly role: LocationRole;
  readonly resolution: Resolution;
  readonly label: string;
  readonly raw: string;
};

export const loadPlaces = Effect.fn('loadPlaces')(function* (
  ids: readonly string[],
) {
  const places = new Map<string, VacancyPlace[]>();
  if (ids.length === 0) return places;
  const db = yield* Db;
  const rows = yield* db
    .select({
      vacancyId: vacancyLocations.vacancyId,
      role: vacancyLocations.role,
      resolution: vacancyLocations.resolution,
      regionCode: vacancyLocations.regionCode,
      countryCode: vacancyLocations.countryCode,
      cityId: vacancyLocations.cityId,
      raw: vacancyLocations.raw,
      cityName: geoCities.name,
      cityNameRu: geoCities.nameRu,
      cityNameEn: geoCities.nameEn,
    })
    .from(vacancyLocations)
    .leftJoin(geoCities, eq(geoCities.id, vacancyLocations.cityId))
    .where(inArray(vacancyLocations.vacancyId, [...ids]))
    .orderBy(asc(vacancyLocations.vacancyId), asc(vacancyLocations.position));
  for (const row of rows) {
    const list = places.get(row.vacancyId) ?? [];
    list.push({
      role: row.role,
      resolution: row.resolution,
      label: placeLabel(row),
      raw: row.raw,
    });
    places.set(row.vacancyId, list);
  }
  return places;
});

function placeLabel(row: {
  readonly regionCode: string | null;
  readonly countryCode: string | null;
  readonly cityId: number | null;
  readonly raw: string;
  readonly cityName: string | null;
  readonly cityNameRu: string | null;
  readonly cityNameEn: string | null;
}): string {
  if (row.regionCode !== null)
    return formatPlace({ kind: 'region', code: row.regionCode }, 'ru');
  if (row.countryCode === null || !isCountryCode(row.countryCode))
    return row.raw;
  if (row.cityId !== null && row.cityName !== null) {
    return formatPlace(
      { kind: 'city', id: row.cityId, countryCode: row.countryCode },
      'ru',
      {
        name: row.cityName,
        nameRu: row.cityNameRu,
        nameEn: row.cityNameEn,
      },
    );
  }
  return formatPlace({ kind: 'country', code: row.countryCode }, 'ru');
}
