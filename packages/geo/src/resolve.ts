import { Db, geoAliases, geoCities, geoRegions } from '@job-market/database';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { Effect } from 'effect';

import type { CityNames } from './format.ts';
import { isCountryCode } from './generated/countries.ts';
import type { CountryCode } from './generated/countries.ts';
import { normalizeName } from './normalize.ts';
import { isAnywhereName } from './place.ts';
import type { Place, RegionCode } from './place.ts';

type PlaceField = 'city' | 'country' | 'region';

export type PlaceInput = Readonly<Partial<Record<PlaceField, string | null>>>;

type UnresolvedReason = 'not_found' | 'ambiguous';

export type ResolvedPlace =
  | {
      readonly status: 'resolved';
      readonly place: Place;
      readonly city: CityNames | null;
    }
  | {
      readonly status: 'partial';
      readonly place: Place;
      readonly city: CityNames | null;
      readonly unresolved: {
        readonly field: PlaceField;
        readonly text: string;
        readonly reason: UnresolvedReason;
      };
    }
  | { readonly status: 'unresolved'; readonly reason: UnresolvedReason };

const CITY_POPULATION_RATIO = 5;

const FIELDS_MOST_PRECISE_FIRST: readonly PlaceField[] = [
  'city',
  'country',
  'region',
];

type City = CityNames & {
  readonly id: number;
  readonly countryCode: CountryCode;
  readonly population: number;
};

type Candidates = {
  readonly cities: readonly City[];
  readonly countries: readonly CountryCode[];
  readonly regions: readonly RegionCode[];
};

type CandidatesByName = ReadonlyMap<string, Candidates>;

type FoundPlace = { readonly place: Place; readonly city: CityNames | null };

type FieldResult = FoundPlace | { readonly reason: UnresolvedReason };

type FieldOutcome = {
  readonly field: PlaceField;
  readonly result: FieldResult;
};

type NormalizedNames = Readonly<Partial<Record<PlaceField, string>>>;

type AliasRow = {
  readonly normalized: string;
  readonly countryCode: string | null;
  readonly regionCode: string | null;
  readonly cityId: number | null;
  readonly cityCountryCode: string | null;
  readonly population: number | null;
  readonly name: string | null;
  readonly nameRu: string | null;
  readonly nameEn: string | null;
};

export const resolvePlaces = Effect.fn('resolvePlaces')(function* (
  inputs: readonly PlaceInput[],
) {
  const normalized = inputs.map((input) => ({
    input,
    names: normalizedNames(input),
  }));
  const names = new Set(
    normalized.flatMap(({ names: byField }) =>
      FIELDS_MOST_PRECISE_FIRST.flatMap((field) => byField[field] ?? []).filter(
        (name) => !isAnywhereName(name),
      ),
    ),
  );
  const candidates: CandidatesByName =
    names.size === 0 ? new Map() : yield* lookup([...names]);
  return normalized.map(({ input, names: byField }): ResolvedPlace =>
    resolveOne(input, byField, candidates),
  );
});

function normalizedNames(input: PlaceInput): NormalizedNames {
  const names: Partial<Record<PlaceField, string>> = {};
  for (const field of FIELDS_MOST_PRECISE_FIRST) {
    const text = input[field];
    if (text === null || text === undefined) continue;
    const name = normalizeName(text);
    if (name !== '') names[field] = name;
  }
  return names;
}

const lookup = Effect.fn('lookup')(function* (names: string[]) {
  const db = yield* Db;
  const rows = yield* db
    .select({
      normalized: geoAliases.normalized,
      countryCode: geoAliases.countryCode,
      regionCode: geoAliases.regionCode,
      cityId: geoAliases.cityId,
      cityCountryCode: geoCities.countryCode,
      population: geoCities.population,
      name: geoCities.name,
      nameRu: geoCities.nameRu,
      nameEn: geoCities.nameEn,
    })
    .from(geoAliases)
    .leftJoin(geoCities, eq(geoCities.id, geoAliases.cityId))
    .leftJoin(geoRegions, eq(geoRegions.code, geoAliases.regionCode))
    .where(
      and(
        inArray(geoAliases.normalized, names),
        isNull(geoCities.archivedAt),
        isNull(geoRegions.archivedAt),
      ),
    );
  return groupByName(rows);
});

function groupByName(rows: readonly AliasRow[]): CandidatesByName {
  const groups = new Map<
    string,
    {
      cities: Map<number, City>;
      countries: Set<CountryCode>;
      regions: Set<RegionCode>;
    }
  >();
  for (const row of rows) {
    let group = groups.get(row.normalized);
    if (group === undefined) {
      group = { cities: new Map(), countries: new Set(), regions: new Set() };
      groups.set(row.normalized, group);
    }
    if (row.countryCode !== null && isCountryCode(row.countryCode)) {
      group.countries.add(row.countryCode);
    }
    if (row.regionCode !== null) group.regions.add(row.regionCode);
    const city = cityOf(row);
    if (city !== undefined) group.cities.set(city.id, city);
  }
  return new Map(
    [...groups].map(([name, group]) => [
      name,
      {
        cities: [...group.cities.values()],
        countries: [...group.countries],
        regions: [...group.regions],
      },
    ]),
  );
}

function cityOf(row: AliasRow): City | undefined {
  if (
    row.cityId === null ||
    row.cityCountryCode === null ||
    !isCountryCode(row.cityCountryCode) ||
    row.population === null ||
    row.name === null
  ) {
    return undefined;
  }
  return {
    id: row.cityId,
    countryCode: row.cityCountryCode,
    population: row.population,
    name: row.name,
    nameRu: row.nameRu,
    nameEn: row.nameEn,
  };
}

function resolveOne(
  input: PlaceInput,
  names: NormalizedNames,
  candidates: CandidatesByName,
): ResolvedPlace {
  const country = fieldResult(names.country, candidates, (found) =>
    pickOne(found.countries.map((code) => ({ kind: 'country', code }))),
  );
  const countryCode =
    country !== undefined &&
    'place' in country &&
    country.place.kind === 'country'
      ? country.place.code
      : undefined;
  const city = fieldResult(names.city, candidates, (found) =>
    pickCity(found.cities, countryCode),
  );
  const region = fieldResult(names.region, candidates, (found) =>
    pickOne(found.regions.map((code) => ({ kind: 'region', code }))),
  );
  return combine(input, [
    ...filled('city', city),
    ...filled('country', country),
    ...filled('region', region),
  ]);
}

function filled(
  field: PlaceField,
  result: FieldResult | undefined,
): FieldOutcome[] {
  return result === undefined ? [] : [{ field, result }];
}

function combine(
  input: PlaceInput,
  outcomesMostPreciseFirst: readonly FieldOutcome[],
): ResolvedPlace {
  const best = outcomesMostPreciseFirst
    .map(({ result }) => result)
    .find((result): result is FoundPlace => 'place' in result);
  const mostPrecise = outcomesMostPreciseFirst[0];
  const missed =
    mostPrecise !== undefined && 'reason' in mostPrecise.result
      ? { field: mostPrecise.field, reason: mostPrecise.result.reason }
      : undefined;
  if (best === undefined) {
    return { status: 'unresolved', reason: missed?.reason ?? 'not_found' };
  }
  if (missed !== undefined) {
    return {
      status: 'partial',
      place: best.place,
      city: best.city,
      unresolved: {
        field: missed.field,
        text: input[missed.field] ?? '',
        reason: missed.reason,
      },
    };
  }
  return { status: 'resolved', place: best.place, city: best.city };
}

function fieldResult(
  name: string | undefined,
  candidates: CandidatesByName,
  pick: (found: Candidates) => FieldResult,
): FieldResult | undefined {
  if (name === undefined) return undefined;
  if (isAnywhereName(name)) return { place: { kind: 'anywhere' }, city: null };
  const found = candidates.get(name);
  if (found === undefined) return { reason: 'not_found' };
  return pick(found);
}

function pickOne(places: readonly Place[]): FieldResult {
  const [first, ...rest] = places;
  if (first === undefined) return { reason: 'not_found' };
  if (rest.length > 0) return { reason: 'ambiguous' };
  return { place: first, city: null };
}

function pickCity(
  cities: readonly City[],
  countryCode: CountryCode | undefined,
): FieldResult {
  const [first, second] = cities
    .filter(
      (city) => countryCode === undefined || city.countryCode === countryCode,
    )
    .toSorted((a, b) => b.population - a.population);
  if (first === undefined) return { reason: 'not_found' };
  if (
    second !== undefined &&
    first.population < second.population * CITY_POPULATION_RATIO
  ) {
    return { reason: 'ambiguous' };
  }
  return {
    place: { kind: 'city', id: first.id, countryCode: first.countryCode },
    city: { name: first.name, nameRu: first.nameRu, nameEn: first.nameEn },
  };
}
