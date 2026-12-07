import { keysOf, lockKeys, resolveCompany } from '@job-market/companies';
import {
  Db,
  vacancies,
  vacancyDuplicates,
  vacancyLocations,
} from '@job-market/db';
import type {
  NewVacancyDuplicateRow,
  NewVacancyLocationRow,
  NewVacancyRow,
} from '@job-market/db';
import type { ExtractedRole } from '@job-market/extractor';
import { and, eq, getColumns, gte, inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { makeDuplicateFinder } from './vacancy-duplicates.ts';
import type { LocatedPlaces } from './vacancy-places.ts';

export type VacancyToSave = Omit<ExtractedRole, 'places'> & LocatedPlaces;

export type SaveSummary = {
  readonly saved: number;
  readonly duplicateOf: readonly string[];
};

const KEEP_ON_REWRITE: ReadonlySet<string> = new Set([
  'id',
  'publicationId',
  'position',
  'createdAt',
  'updatedAt',
  'searchVector',
]);

const OVERWRITE = {
  ...Object.fromEntries(
    Object.entries(getColumns(vacancies))
      .filter(([key]) => !KEEP_ON_REWRITE.has(key))
      .map(([key, column]) => [
        key,
        sql`excluded.${sql.identifier(column.name)}`,
      ]),
  ),
  updatedAt: sql`now()`,
};

function vacancyRow(
  publicationId: string,
  position: number,
  role: VacancyToSave,
  companyId: string | null,
): NewVacancyRow {
  const { places: _places, ...fields } = role;
  return {
    ...fields,
    publicationId,
    position,
    companyId,
    locations: [...fields.locations],
    employmentTypes: [...fields.employmentTypes],
    skills: [...fields.skills],
    niceSkills: [...fields.niceSkills],
    responsibilities: [...fields.responsibilities],
    requirements: [...fields.requirements],
    benefits: [...fields.benefits],
  };
}

type KeptRole = {
  readonly role: VacancyToSave;
  readonly companyId: string | null;
};

type RolesToWrite = {
  readonly kept: readonly KeptRole[];
  readonly summary: SaveSummary;
  readonly duplicates: readonly NewVacancyDuplicateRow[];
};

function splitDuplicates(
  publicationId: string,
  roles: readonly VacancyToSave[],
  companyIds: readonly (string | null)[],
  originals: readonly (string | null)[],
): RolesToWrite {
  const duplicates: NewVacancyDuplicateRow[] = roles.flatMap((role, index) => {
    const originalId = originals[index] ?? null;
    return originalId === null
      ? []
      : [{ publicationId, originalId, title: role.title }];
  });
  const kept = roles.flatMap((role, index) =>
    originals[index] === null
      ? [{ role, companyId: companyIds[index] ?? null }]
      : [],
  );
  return {
    kept,
    summary: {
      saved: kept.length,
      duplicateOf: duplicates.map((row) => row.originalId),
    },
    duplicates,
  };
}

function placeRows(
  saved: readonly { readonly id: string; readonly position: number }[],
  kept: readonly KeptRole[],
): NewVacancyLocationRow[] {
  return saved.flatMap(({ id, position }) =>
    (kept[position]?.role.places ?? []).map((place, index) => ({
      vacancyId: id,
      position: index,
      role: place.role,
      resolution: place.resolution,
      regionCode: place.regionCode,
      countryCode: place.countryCode,
      cityId: place.cityId,
      raw: place.raw,
    })),
  );
}

const makeCompanyMatcher = Effect.gen(function* () {
  const db = yield* Db;

  const lockCompanies = Effect.fn('lockCompanies')(function* (
    companyIds: readonly (string | null)[],
  ) {
    const ids = [...new Set(companyIds.filter((id) => id !== null))].toSorted();
    for (const id of ids) {
      yield* db.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`company:${id}`}, 0))`,
      );
    }
  });

  return Effect.fn('matchCompanies')(function* (
    roles: readonly VacancyToSave[],
  ) {
    const inputs = roles.map((role) => ({
      company: role.company,
      companyUrl: role.companyUrl,
    }));
    yield* lockKeys(
      inputs.flatMap((input) => keysOf(input.company, input.companyUrl)),
    ).pipe(Effect.provideService(Db, db));
    const companyIds = yield* Effect.forEach(inputs, (input) =>
      resolveCompany(input).pipe(
        Effect.map((match) => match?.companyId ?? null),
        Effect.provideService(Db, db),
      ),
    );
    yield* lockCompanies(companyIds);
    return companyIds;
  });
});

export const makeVacancyWriter = Effect.gen(function* () {
  const db = yield* Db;
  const matchCompanies = yield* makeCompanyMatcher;
  const findDuplicates = yield* makeDuplicateFinder;

  const replaceDuplicates = Effect.fn('replaceDuplicates')(function* (
    publicationId: string,
    duplicates: readonly NewVacancyDuplicateRow[],
  ) {
    yield* db
      .delete(vacancyDuplicates)
      .where(eq(vacancyDuplicates.publicationId, publicationId));
    if (duplicates.length > 0)
      yield* db.insert(vacancyDuplicates).values([...duplicates]);
  });

  return Effect.fn('saveVacancies')(function* (
    publicationId: string,
    roles: readonly VacancyToSave[],
  ) {
    const companyIds = roles.length === 0 ? [] : yield* matchCompanies(roles);
    const originals = yield* findDuplicates(publicationId, roles, companyIds);
    const { kept, summary, duplicates } = splitDuplicates(
      publicationId,
      roles,
      companyIds,
      originals,
    );
    yield* replaceDuplicates(publicationId, duplicates);

    yield* db
      .delete(vacancies)
      .where(
        and(
          eq(vacancies.publicationId, publicationId),
          gte(vacancies.position, kept.length),
        ),
      );
    if (kept.length === 0) return summary;

    const saved = yield* db
      .insert(vacancies)
      .values(
        kept.map(({ role, companyId }, position) =>
          vacancyRow(publicationId, position, role, companyId),
        ),
      )
      .onConflictDoUpdate({
        target: [vacancies.publicationId, vacancies.position],
        set: OVERWRITE,
      })
      .returning({ id: vacancies.id, position: vacancies.position });

    yield* db.delete(vacancyLocations).where(
      inArray(
        vacancyLocations.vacancyId,
        saved.map((row) => row.id),
      ),
    );
    const places = placeRows(saved, kept);
    if (places.length > 0) yield* db.insert(vacancyLocations).values(places);
    return summary;
  });
});
