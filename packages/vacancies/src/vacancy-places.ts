import { Db, vacancyLocations } from '@job-market/database';
import type { NewVacancyLocationRow } from '@job-market/database';
import { resolvePlaces } from '@job-market/geo/server';
import type { ResolvedPlace } from '@job-market/geo/server';
import { eq } from 'drizzle-orm';
import { Effect, Schema } from 'effect';

import type { PlaceWords } from './vacancy-fields.ts';

export class GeoError extends Schema.TaggedError<GeoError>()('GeoError', {
  cause: Schema.Defect(),
}) {}

export type VacancyLocation = Omit<NewVacancyLocationRow, 'vacancyId'>;

export type LocatedPlaces = {
  readonly locations: readonly VacancyLocation[];
  readonly isRemoteFromAnywhere: boolean;
  readonly raws: readonly string[];
};

type NamedPlace = {
  readonly words: typeof PlaceWords.Type;
  readonly position: number;
};

function locationOf(
  { words, position }: NamedPlace,
  resolved: ResolvedPlace,
): VacancyLocation | undefined {
  const located = {
    position,
    role: words.remote ? 'hiring' : 'office',
    raw: words.raw,
  } as const;
  if (resolved.status === 'unresolved') {
    return { ...located, resolution: resolved.reason };
  }
  const { place } = resolved;
  const resolution = resolved.status;
  if (place.kind === 'anywhere') return undefined;
  if (place.kind === 'region') {
    return { ...located, resolution, regionCode: place.code };
  }
  if (place.kind === 'country') {
    return { ...located, resolution, countryCode: place.code };
  }
  return {
    ...located,
    resolution,
    countryCode: place.countryCode,
    cityId: place.id,
  };
}

function locatedPlacesOf(
  named: readonly NamedPlace[],
  resolved: readonly ResolvedPlace[],
): LocatedPlaces {
  const locations: VacancyLocation[] = [];
  let isRemoteFromAnywhere = false;
  for (const [index, place] of named.entries()) {
    const result = resolved[index];
    if (result === undefined) continue;
    const location = locationOf(place, result);
    if (location === undefined) isRemoteFromAnywhere = true;
    else locations.push(location);
  }
  return {
    locations,
    isRemoteFromAnywhere,
    raws: named.map(({ words }) => words.raw),
  };
}

export const locatePlaces = Effect.fn('locatePlaces')(function* (
  places: readonly (typeof PlaceWords.Type)[],
) {
  const named = places.flatMap((words, position): NamedPlace[] =>
    words.raw.trim() === '' ? [] : [{ words, position }],
  );
  const resolved = yield* resolvePlaces(
    named.map(({ words }) => ({
      country: words.country,
      city: words.city,
      region: words.region,
    })),
  ).pipe(Effect.mapError((cause) => new GeoError({ cause })));
  return locatedPlacesOf(named, resolved);
});

export const replaceVacancyLocations = Effect.fn('replaceVacancyLocations')(
  function* (vacancyId: string, locations: readonly VacancyLocation[]) {
    const db = yield* Db;
    yield* db
      .delete(vacancyLocations)
      .where(eq(vacancyLocations.vacancyId, vacancyId));
    if (locations.length === 0) return;
    yield* db
      .insert(vacancyLocations)
      .values(locations.map((location) => ({ ...location, vacancyId })));
  },
);
