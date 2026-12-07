import { Db, publications, vacancies, vacancyLocations } from '@job-market/db';
import { and, asc, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import { Effect } from 'effect';

import type { LocatedPlace } from './vacancy-places.ts';

export const DUPLICATE_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type DuplicateFields = {
  readonly title: string;
  readonly seniority: string | null;
  readonly workplace: string | null;
  readonly countries: readonly string[];
  readonly cities: readonly number[];
};

type RoleToCompare = {
  readonly title: string;
  readonly seniority: string | null;
  readonly workplace: string | null;
  readonly places: readonly Pick<LocatedPlace, 'countryCode' | 'cityId'>[];
};

type Candidate = DuplicateFields & {
  readonly companyId: string | null;
  readonly publicationId: string;
};

export function titleKey(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replaceAll(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}

function differ(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && a !== b;
}

function disjoint<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length > 0 && b.length > 0 && !a.some((item) => b.includes(item));
}

export function isSameRole(a: DuplicateFields, b: DuplicateFields): boolean {
  const key = titleKey(a.title);
  if (key === '' || key !== titleKey(b.title)) return false;
  if (differ(a.seniority, b.seniority) || differ(a.workplace, b.workplace))
    return false;
  return !disjoint(a.countries, b.countries) && !disjoint(a.cities, b.cities);
}

function fieldsOf(role: RoleToCompare): DuplicateFields {
  return {
    title: role.title,
    seniority: role.seniority,
    workplace: role.workplace,
    countries: role.places.flatMap((place) => place.countryCode ?? []),
    cities: role.places.flatMap((place) => place.cityId ?? []),
  };
}

const postedAtOf = Effect.fn('postedAtOf')(function* (publicationId: string) {
  const db = yield* Db;
  const [publication] = yield* db
    .select({ postedAt: publications.postedAt })
    .from(publications)
    .where(eq(publications.id, publicationId));
  return publication?.postedAt.getTime();
});

const placesOf = Effect.fn('placesOf')(function* (
  vacancyIds: readonly string[],
) {
  const db = yield* Db;
  return yield* db
    .select({
      vacancyId: vacancyLocations.vacancyId,
      countryCode: vacancyLocations.countryCode,
      cityId: vacancyLocations.cityId,
    })
    .from(vacancyLocations)
    .where(inArray(vacancyLocations.vacancyId, [...vacancyIds]));
});

const findCandidates = Effect.fn('findCandidates')(function* (
  publicationId: string,
  companyIds: readonly string[],
) {
  const postedAt = yield* postedAtOf(publicationId);
  if (postedAt === undefined) return [];
  const windowMs = DUPLICATE_WINDOW_DAYS * DAY_MS;
  const db = yield* Db;
  const rows = yield* db
    .select({
      id: vacancies.id,
      publicationId: vacancies.publicationId,
      companyId: vacancies.companyId,
      title: vacancies.title,
      seniority: vacancies.seniority,
      workplace: vacancies.workplace,
    })
    .from(vacancies)
    .innerJoin(publications, eq(publications.id, vacancies.publicationId))
    .where(
      and(
        inArray(vacancies.companyId, [...companyIds]),
        ne(vacancies.publicationId, publicationId),
        gte(publications.postedAt, new Date(postedAt - windowMs)),
        lte(publications.postedAt, new Date(postedAt + windowMs)),
      ),
    )
    .orderBy(asc(vacancies.createdAt), asc(vacancies.id));
  if (rows.length === 0) return [];
  const places = yield* placesOf(rows.map((row) => row.id));
  return rows.map((row): Candidate => {
    const own = places.filter((place) => place.vacancyId === row.id);
    return {
      publicationId: row.publicationId,
      companyId: row.companyId,
      title: row.title,
      seniority: row.seniority,
      workplace: row.workplace,
      countries: own.flatMap((place) => place.countryCode ?? []),
      cities: own.flatMap((place) => place.cityId ?? []),
    };
  });
});

export const findDuplicates = Effect.fn('findDuplicates')(function* (
  publicationId: string,
  roles: readonly RoleToCompare[],
  companyIds: readonly (string | null)[],
) {
  const known = [...new Set(companyIds.filter((id) => id !== null))];
  if (known.length === 0) return roles.map(() => null);
  const candidates = yield* findCandidates(publicationId, known);
  return roles.map((role, index) => {
    const companyId = companyIds[index] ?? null;
    if (companyId === null) return null;
    const fields = fieldsOf(role);
    const original = candidates.find(
      (candidate) =>
        candidate.companyId === companyId && isSameRole(fields, candidate),
    );
    return original?.publicationId ?? null;
  });
});
