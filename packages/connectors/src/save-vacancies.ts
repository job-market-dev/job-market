import { keysOf, lockKeys, resolveCompany } from '@job-market/companies';
import {
  Db,
  vacancies,
  vacancyDuplicates,
  vacancyLocations,
} from '@job-market/db';
import type { NewVacancyDuplicateRow, NewVacancyRow } from '@job-market/db';
import type { ExtractedRole } from '@job-market/extractor';
import { and, eq, getColumns, gte, inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { findDuplicates } from './vacancy-duplicates.ts';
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

const lockCompanies = Effect.fn('lockCompanies')(function* (
  companyIds: readonly (string | null)[],
) {
  const db = yield* Db;
  const ids = [...new Set(companyIds.filter((id) => id !== null))].toSorted();
  for (const id of ids) {
    yield* db.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`company:${id}`}, 0))`,
    );
  }
});

const matchCompanies = Effect.fn('matchCompanies')(function* (
  roles: readonly VacancyToSave[],
) {
  const inputs = roles.map((role) => ({
    company: role.company,
    companyUrl: role.companyUrl,
  }));
  yield* lockKeys(
    inputs.flatMap((input) => keysOf(input.company, input.companyUrl)),
  );
  const companyIds = yield* Effect.forEach(inputs, (input) =>
    resolveCompany(input).pipe(Effect.map((match) => match?.companyId ?? null)),
  );
  yield* lockCompanies(companyIds);
  return companyIds;
});

const rolesToWrite = Effect.fn('rolesToWrite')(function* (
  publicationId: string,
  allRoles: readonly VacancyToSave[],
) {
  const allCompanyIds =
    allRoles.length === 0 ? [] : yield* matchCompanies(allRoles);
  const originals = yield* findDuplicates(
    publicationId,
    allRoles,
    allCompanyIds,
  );
  const duplicates: NewVacancyDuplicateRow[] = allRoles.flatMap(
    (role, index) => {
      const originalId = originals[index] ?? null;
      return originalId === null
        ? []
        : [{ publicationId, originalId, title: role.title }];
    },
  );
  const kept = allRoles.flatMap((role, index) =>
    originals[index] === null
      ? [{ role, companyId: allCompanyIds[index] ?? null }]
      : [],
  );
  const summary: SaveSummary = {
    saved: kept.length,
    duplicateOf: duplicates.map((row) => row.originalId),
  };
  return { kept, summary, duplicates };
});

const replaceDuplicates = Effect.fn('replaceDuplicates')(function* (
  publicationId: string,
  duplicates: readonly NewVacancyDuplicateRow[],
) {
  const db = yield* Db;
  yield* db
    .delete(vacancyDuplicates)
    .where(eq(vacancyDuplicates.publicationId, publicationId));
  if (duplicates.length > 0)
    yield* db.insert(vacancyDuplicates).values([...duplicates]);
});

export const saveVacancies = Effect.fn('saveVacancies')(function* (
  publicationId: string,
  allRoles: readonly VacancyToSave[],
) {
  const { kept, summary, duplicates } = yield* rolesToWrite(
    publicationId,
    allRoles,
  );
  yield* replaceDuplicates(publicationId, duplicates);

  const db = yield* Db;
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
  const places = saved.flatMap(({ id, position }) =>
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
  if (places.length > 0) yield* db.insert(vacancyLocations).values(places);
  return summary;
});
