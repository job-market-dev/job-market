import type { ResolvedPlace } from '@job-market/geo/server';

import type { PlaceWords } from '../schemas.ts';
import type { LocatedPlaces, NewVacancyLocation } from '../types.ts';

export type NamedPlace = {
  readonly words: typeof PlaceWords.Type;
  readonly position: number;
};

function locationOf(
  { words, position }: NamedPlace,
  resolved: ResolvedPlace,
): NewVacancyLocation | undefined {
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

export function locatedPlacesOf(
  named: readonly NamedPlace[],
  resolved: readonly ResolvedPlace[],
): LocatedPlaces {
  const locations: NewVacancyLocation[] = [];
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
