import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, companies, vacancies } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import type { VacancyFilters } from '../types.ts';
import { Vacancies } from '../vacancies.ts';
import { newVacancy, noFilters, testVacancies } from './vacancy.test-utils.ts';

const saveWithFields = Effect.fn('saveWithFields')(function* (
  fields: Partial<(typeof newVacancy)['fields']>,
) {
  const vacancyService = yield* Vacancies;
  return yield* vacancyService.save(
    {
      ...newVacancy,
      fields: { ...newVacancy.fields, ...fields },
    },
    null,
  );
});

const saveGradesAndWorkplaces = Effect.fn('saveGradesAndWorkplaces')(
  function* () {
    const juniorRemoteId = yield* saveWithFields({
      seniorities: ['junior'],
      workplace: 'remote',
    });
    yield* saveWithFields({ seniorities: ['middle'], workplace: 'onsite' });
    yield* saveWithFields({ seniorities: ['senior'], workplace: 'remote' });
    return juniorRemoteId;
  },
);

const listedIds = Effect.fn('listedIds')(function* (filters: VacancyFilters) {
  const vacancyService = yield* Vacancies;
  const page = yield* vacancyService.list(filters, 1);
  return page.vacancies.map(({ id }) => id);
});

const insertCompany = Effect.fn('insertCompany')(function* (name: string) {
  const db = yield* Db;
  const [company] = yield* db
    .insert(companies)
    .values({ name })
    .returning({ id: companies.id });
  assert.ok(company !== undefined);
  return company.id;
});

const saveCompanyOnTwoBoards = Effect.fn('saveCompanyOnTwoBoards')(
  function* () {
    const vacancyService = yield* Vacancies;
    const companyId = yield* insertCompany('Quokkasoft');
    const greenhouseId = yield* vacancyService.save(
      {
        ...newVacancy,
        companyId,
        sourceName: 'Greenhouse',
      },
      null,
    );
    const ashbyId = yield* vacancyService.save(
      {
        ...newVacancy,
        companyId,
        sourceName: 'Ashby',
      },
      null,
    );
    const otherId = yield* vacancyService.save(newVacancy, null);
    return { companyId, companyIds: [greenhouseId, ashbyId], otherId };
  },
);

const matchesWeighted = Effect.fn('matchesWeighted')(function* (
  vacancyId: string,
  query: string,
) {
  const db = yield* Db;
  const [row] = yield* db
    .select({
      matches: sql<boolean>`${vacancies.searchVector} @@ to_tsquery('english', ${query})`,
    })
    .from(vacancies)
    .where(eq(vacancies.id, vacancyId));
  return row?.matches;
});

describe('Vacancies.save', () => {
  test('weights the title A, the company and skills B, the extracted sections C and the source description D', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const vacancyId = yield* vacancyService.save(newVacancy, null);

        const matches = yield* Effect.forEach(
          [
            'platform:A',
            'quokkasoft:B',
            'quokkasoft:A',
            'terraform:B',
            'terraform:A',
            'observability:C',
            'sabbatical:C',
            'kubernetes:D',
            'kubernetes:C',
          ],
          (query) => matchesWeighted(vacancyId, query),
          { concurrency: 1 },
        );

        assert.deepEqual(matches, [
          true,
          true,
          false,
          true,
          false,
          true,
          true,
          true,
          false,
        ]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });
});

describe('Vacancies.reindexSearch', () => {
  test('rebuilds the search vector from the stored fields, skills and the passed source description like save', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const db = yield* Db;
        const vacancyService = yield* Vacancies;
        const vacancyId = yield* vacancyService.save(newVacancy, null);
        yield* db
          .update(vacancies)
          .set({ searchVector: sql`to_tsvector('simple'::regconfig, '')` })
          .where(eq(vacancies.id, vacancyId));

        yield* vacancyService.reindexSearch(
          vacancyId,
          'We write C++ every day.',
        );

        const matches = yield* Effect.forEach(
          [
            'platform:A',
            'quokkasoft:B',
            'terraform:B',
            'observability:C',
            'sabbatical:C',
            'cplusplus:D',
            'kubernetes',
          ],
          (query) => matchesWeighted(vacancyId, query),
          { concurrency: 1 },
        );
        assert.deepEqual(matches, [true, true, true, true, true, true, false]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });
});

describe('Vacancies.list', () => {
  test('С1. Только живые вакансии', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const db = yield* Db;
        const vacancyService = yield* Vacancies;
        const openId = yield* vacancyService.save(newVacancy, null);
        const closedId = yield* vacancyService.save(newVacancy, null);
        const duplicateId = yield* vacancyService.save(newVacancy, null);
        yield* vacancyService.save(
          {
            ...newVacancy,
            expiresAt: new Date('2026-12-05T00:00:00Z'),
          },
          null,
        );
        yield* db
          .update(vacancies)
          .set({
            closedAt: new Date('2026-12-02T00:00:00Z'),
            closedReason: 'gone',
          })
          .where(eq(vacancies.id, closedId));
        yield* db
          .update(vacancies)
          .set({ duplicateOfId: openId })
          .where(eq(vacancies.id, duplicateId));
        yield* TestClock.setTime(Date.parse('2026-12-10T00:00:00Z'));
        const page = yield* vacancyService.list(noFilters, 1);

        assert.equal(page.total, 1);
        assert.deepEqual(
          page.vacancies.map(({ id }) => id),
          [openId],
        );
      }).pipe(Effect.provide(testVacancies), Effect.provide(TestClock.layer())),
    );
  });

  test('С3. Фильтр даты', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const todayId = yield* vacancyService.save(
          {
            ...newVacancy,
            postedAt: new Date('2026-12-10T08:00:00Z'),
          },
          null,
        );
        yield* vacancyService.save(
          {
            ...newVacancy,
            postedAt: new Date('2026-11-30T08:00:00Z'),
          },
          null,
        );
        yield* TestClock.setTime(Date.parse('2026-12-10T12:00:00Z'));
        const page = yield* vacancyService.list(
          { ...noFilters, posted: ['7d'] },
          1,
        );

        assert.equal(page.total, 1);
        assert.deepEqual(
          page.vacancies.map(({ id }) => id),
          [todayId],
        );
      }).pipe(Effect.provide(testVacancies), Effect.provide(TestClock.layer())),
    );
  });
});

describe('Vacancies.list: грейд, формат, занятость, форма найма', () => {
  test('С4. Внутри фильтра «или», между фильтрами «и»', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const juniorRemoteId = yield* saveGradesAndWorkplaces();

        const ids = yield* listedIds({
          ...noFilters,
          grade: ['junior', 'middle'],
          workplace: ['remote'],
        });

        assert.deepEqual(ids, [juniorRemoteId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С6. «Не указан»', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const noGradeId = yield* saveWithFields({ seniorities: [] });
        yield* saveWithFields({ seniorities: ['senior'] });

        const ids = yield* listedIds({ ...noFilters, grade: ['unknown'] });

        assert.deepEqual(ids, [noGradeId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С7. Удалённо из любой страны', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const remote = {
          ...newVacancy,
          fields: { ...newVacancy.fields, workplace: 'remote' as const },
        };
        const anywhereId = yield* vacancyService.save(
          {
            ...remote,
            fields: {
              ...remote.fields,
              places: [
                {
                  raw: 'Worldwide',
                  country: null,
                  city: null,
                  region: 'Worldwide',
                  remote: true,
                },
              ],
            },
          },
          null,
        );
        yield* vacancyService.save(remote, null);

        const ids = yield* listedIds({
          ...noFilters,
          workplace: ['remote'],
          anywhere: ['1'],
        });

        assert.deepEqual(ids, [anywhereId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С8. Занятость и найм', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const fullTimeId = yield* saveWithFields({
          workHours: ['full_time'],
          contractTypes: ['contractor'],
        });
        yield* saveWithFields({ workHours: [], contractTypes: [] });

        const byHours = yield* listedIds({
          ...noFilters,
          hours: ['full_time'],
        });
        const byContract = yield* listedIds({
          ...noFilters,
          contract: ['contractor'],
        });

        assert.deepEqual(byHours, [fullTimeId]);
        assert.deepEqual(byContract, [fullTimeId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });
});

describe('Vacancies.facets', () => {
  test('С5. Число у значения не зависит от своего фильтра', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        yield* vacancyService.save(
          {
            ...newVacancy,
            postedAt: new Date('2026-12-10T08:00:00Z'),
          },
          null,
        );
        yield* vacancyService.save(
          {
            ...newVacancy,
            postedAt: new Date('2026-11-30T08:00:00Z'),
          },
          null,
        );
        yield* vacancyService.save(
          {
            ...newVacancy,
            postedAt: new Date('2026-12-10T09:00:00Z'),
            expiresAt: new Date('2026-12-10T10:00:00Z'),
          },
          null,
        );
        yield* TestClock.setTime(Date.parse('2026-12-10T12:00:00Z'));
        const page = yield* vacancyService.list(
          { ...noFilters, posted: ['1d'] },
          1,
        );
        const selected = yield* vacancyService.facets({
          ...noFilters,
          posted: ['1d'],
        });
        const unselected = yield* vacancyService.facets(noFilters);

        assert.equal(page.total, 1);
        assert.deepEqual(selected.posted, {
          '1d': 1,
          '3d': 1,
          '7d': 1,
          '30d': 2,
        });
        assert.deepEqual(selected.posted, unselected.posted);
      }).pipe(Effect.provide(testVacancies), Effect.provide(TestClock.layer())),
    );
  });

  test('С5. Число у значения не зависит от своего фильтра: грейд и формат', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        yield* saveGradesAndWorkplaces();
        const facets = yield* vacancyService.facets({
          ...noFilters,
          grade: ['junior'],
        });

        assert.equal(facets.grade['junior'], 1);
        assert.equal(facets.grade['middle'], 1);
        assert.deepEqual(facets.workplace, { remote: 1, hybrid: 0, onsite: 0 });
      }).pipe(Effect.provide(testVacancies)),
    );
  });
});

describe('Vacancies: «Дополнительно» и компания', () => {
  test('С9. Дополнительно', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const relocationId = yield* saveWithFields({
          relocation: true,
          hiringParty: 'employer',
        });
        yield* saveWithFields({ relocation: false, hiringParty: 'agency' });
        const unknownPartyId = yield* saveWithFields({
          relocation: null,
          hiringParty: 'unknown',
        });
        const byRelocation = yield* listedIds({
          ...noFilters,
          extra: ['relocation'],
        });
        const withoutAgencies = yield* listedIds({
          ...noFilters,
          extra: ['no_agency'],
        });
        const both = yield* listedIds({
          ...noFilters,
          extra: ['relocation', 'no_agency'],
        });
        const facets = yield* vacancyService.facets({
          ...noFilters,
          extra: ['relocation'],
        });

        assert.deepEqual(byRelocation, [relocationId]);
        assert.deepEqual(
          withoutAgencies.toSorted(),
          [relocationId, unknownPartyId].toSorted(),
        );
        assert.deepEqual(
          both.toSorted(),
          [relocationId, unknownPartyId].toSorted(),
        );
        assert.deepEqual(facets.extra, {
          relocation: 1,
          visa: 0,
          equity: 0,
          no_agency: 2,
        });
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С10. Компания', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const { companyId, companyIds } = yield* saveCompanyOnTwoBoards();
        const facets = yield* vacancyService.facets(noFilters);
        const ids = yield* listedIds({ ...noFilters, company: [companyId] });

        assert.deepEqual(facets.companies, [
          { id: companyId, name: 'Quokkasoft' },
        ]);
        assert.deepEqual(facets.company, { [companyId]: 2 });
        assert.deepEqual(ids.toSorted(), companyIds.toSorted());
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С12. Мусор в адресе: неверный id компании — как без фильтра', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const { companyIds, otherId } = yield* saveCompanyOnTwoBoards();
        const goneCompanyId = yield* insertCompany('Gone');
        const unknown = yield* vacancyService.list(
          {
            ...noFilters,
            company: ['00000000-0000-4000-8000-000000000000', goneCompanyId],
          },
          1,
        );

        assert.deepEqual(
          unknown.vacancies.map(({ id }) => id).toSorted(),
          [...companyIds, otherId].toSorted(),
        );
      }).pipe(Effect.provide(testVacancies)),
    );
  });
});
