import { isCountryCode } from './generated/countries.ts';
import type { CountryCode } from './generated/countries.ts';
import { normalizeName } from './normalize.ts';

export type RegionCode = string;

export type Place =
  | {
      readonly kind: 'city';
      readonly id: number;
      readonly countryCode: CountryCode;
    }
  | { readonly kind: 'country'; readonly code: CountryCode }
  | { readonly kind: 'region'; readonly code: RegionCode }
  | { readonly kind: 'anywhere' };

export type PlaceRef =
  | { readonly kind: 'city'; readonly id: number }
  | { readonly kind: 'country'; readonly code: CountryCode }
  | { readonly kind: 'region'; readonly code: RegionCode }
  | { readonly kind: 'anywhere' };

export type PlaceKey =
  | `city:${number}`
  | `country:${CountryCode}`
  | `region:${string}`
  | 'anywhere';

const REGION_CODE = /^[a-z][a-z_]*$/u;
const CITY_ID = /^[1-9]\d*$/u;

export function placeKey(place: PlaceRef): PlaceKey {
  if (place.kind === 'city') {
    return `city:${place.id}`;
  }
  if (place.kind === 'country') {
    return `country:${place.code}`;
  }
  if (place.kind === 'region') {
    return `region:${place.code}`;
  }
  return 'anywhere';
}

export function parsePlaceKey(key: string): PlaceRef | undefined {
  if (key === 'anywhere') return { kind: 'anywhere' };
  const separator = key.indexOf(':');
  if (separator <= 0) return undefined;
  const kind = key.slice(0, separator);
  const value = key.slice(separator + 1);
  if (kind === 'city' && CITY_ID.test(value)) {
    const id = Number(value);
    if (Number.isSafeInteger(id)) return { kind: 'city', id };
  }
  if (kind === 'country' && isCountryCode(value))
    return { kind: 'country', code: value };
  if (kind === 'region' && REGION_CODE.test(value))
    return { kind: 'region', code: value };
  return undefined;
}

const ANYWHERE_NAMES: ReadonlySet<string> = new Set(
  ['worldwide', 'anywhere', 'весь мир', 'откуда угодно'].map((name) =>
    normalizeName(name),
  ),
);

export function isAnywhereName(normalizedName: string): boolean {
  return ANYWHERE_NAMES.has(normalizedName);
}
