import { Db } from '@job-market/db';
import type { NewVacancyLocationRow } from '@job-market/db';
import type { ExtractedRole } from '@job-market/extractor';
import { resolvePlaces } from '@job-market/geo/server';
import type { ResolvedPlace } from '@job-market/geo/server';
import { Effect } from 'effect';

type PlaceWords = ExtractedRole['places'][number];

type RoleToLocate = Pick<ExtractedRole, 'places'>;

export type LocatedPlace = Readonly<
  Omit<NewVacancyLocationRow, 'vacancyId' | 'position'>
>;

export type LocatedPlaces = {
  readonly places: readonly LocatedPlace[];
  readonly isRemoteFromAnywhere: boolean;
  readonly locations: readonly string[];
};

type Outcome =
  | { readonly kind: 'row'; readonly row: LocatedPlace }
  | { readonly kind: 'anywhere' }
  | { readonly kind: 'dropped' };

export const makePlaceLocator = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('locateVacancyPlaces')(function* (
    roles: readonly RoleToLocate[],
  ) {
    const resolved = yield* resolvePlaces(
      roles.flatMap((role) => role.places),
    ).pipe(Effect.provideService(Db, db));
    return locateRoles(roles, resolved);
  });
});

export function locateRoles(
  roles: readonly RoleToLocate[],
  resolvedInRoleOrder: readonly ResolvedPlace[],
): readonly LocatedPlaces[] {
  let offset = 0;
  return roles.map((role) => {
    const slice = resolvedInRoleOrder.slice(
      offset,
      offset + role.places.length,
    );
    offset += role.places.length;
    return locateRole(role.places, slice);
  });
}

function locateRole(
  places: readonly PlaceWords[],
  resolved: readonly ResolvedPlace[],
): LocatedPlaces {
  const rows: LocatedPlace[] = [];
  const locations: string[] = [];
  let isRemoteFromAnywhere = false;
  for (const [index, place] of places.entries()) {
    const result = resolved[index];
    if (result === undefined) continue;
    const located = outcome(place, result);
    if (located.kind === 'dropped') continue;
    locations.push(place.raw);
    if (located.kind === 'anywhere') isRemoteFromAnywhere = true;
    else rows.push(located.row);
  }
  return { places: rows, isRemoteFromAnywhere, locations };
}

function outcome(place: PlaceWords, resolved: ResolvedPlace): Outcome {
  const { role, raw } = place;
  if (resolved.status === 'unresolved') {
    return { kind: 'row', row: { role, raw, resolution: resolved.reason } };
  }
  const found = resolved.place;
  if (found.kind === 'anywhere')
    return role === 'hiring' ? { kind: 'anywhere' } : { kind: 'dropped' };
  if (found.kind === 'region') {
    return {
      kind: 'row',
      row: { role, raw, resolution: 'resolved', regionCode: found.code },
    };
  }
  if (found.kind === 'country') {
    return {
      kind: 'row',
      row: { role, raw, resolution: resolved.status, countryCode: found.code },
    };
  }
  return {
    kind: 'row',
    row: {
      role,
      raw,
      resolution: 'resolved',
      cityId: found.id,
      countryCode: found.countryCode,
    },
  };
}
