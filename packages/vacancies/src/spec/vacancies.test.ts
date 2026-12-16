import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, vacancies } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';
import { TestClock } from 'effect/testing';

import { Vacancies } from '../vacancies.ts';
import type { VacancyFilters } from '../vacancy-page.ts';
import { runInRolledBackTransaction } from './db.test-utils.ts';
import { newVacancy } from './vacancy.test-utils.ts';

const noFilters: VacancyFilters = {
  grade: [],
  workplace: [],
  anywhere: [],
  hours: [],
  contract: [],
  posted: [],
};

const saveWithFields = Effect.fn('saveWithFields')(function* (
  fields: Partial<(typeof newVacancy)['fields']>,
) {
  const vacancyService = yield* Vacancies;
  return yield* vacancyService.save({
    ...newVacancy,
    fields: { ...newVacancy.fields, ...fields },
  });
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
  const now = yield* DateTime.now;
  const page = yield* vacancyService.list(filters, 1, now);
  return page.vacancies.map(({ id }) => id);
});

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
  test('weights the title A, the company B, the extracted sections C and the source description D', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const vacancyId = yield* vacancyService.save(newVacancy);

        const matches = yield* Effect.forEach(
          [
            'platform:A',
            'quokkasoft:B',
            'quokkasoft:A',
            'observability:C',
            'sabbatical:C',
            'kubernetes:D',
            'kubernetes:C',
          ],
          (query) => matchesWeighted(vacancyId, query),
          { concurrency: 1 },
        );

        assert.deepEqual(matches, [true, true, false, true, true, true, false]);
      }).pipe(Effect.provide(Vacancies.layerWithoutDependencies)),
    );
  });
});

describe('Vacancies.list', () => {
  test('С1. Только живые вакансии', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const db = yield* Db;
        const vacancyService = yield* Vacancies;
        const openId = yield* vacancyService.save(newVacancy);
        const closedId = yield* vacancyService.save(newVacancy);
        const duplicateId = yield* vacancyService.save(newVacancy);
        yield* vacancyService.save({
          ...newVacancy,
          expiresAt: new Date('2026-12-05T00:00:00Z'),
        });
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
        const now = yield* DateTime.now;

        const page = yield* vacancyService.list(noFilters, 1, now);

        assert.equal(page.total, 1);
        assert.deepEqual(
          page.vacancies.map(({ id }) => id),
          [openId],
        );
      }).pipe(
        Effect.provide(Vacancies.layerWithoutDependencies),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  test('С3. Фильтр даты', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const todayId = yield* vacancyService.save({
          ...newVacancy,
          postedAt: new Date('2026-12-10T08:00:00Z'),
        });
        yield* vacancyService.save({
          ...newVacancy,
          postedAt: new Date('2026-11-30T08:00:00Z'),
        });
        yield* TestClock.setTime(Date.parse('2026-12-10T12:00:00Z'));
        const now = yield* DateTime.now;

        const page = yield* vacancyService.list(
          { ...noFilters, posted: ['7d'] },
          1,
          now,
        );

        assert.equal(page.total, 1);
        assert.deepEqual(
          page.vacancies.map(({ id }) => id),
          [todayId],
        );
      }).pipe(
        Effect.provide(Vacancies.layerWithoutDependencies),
        Effect.provide(TestClock.layer()),
      ),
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
      }).pipe(Effect.provide(Vacancies.layerWithoutDependencies)),
    );
  });

  test('С6. «Не указан»', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const noGradeId = yield* saveWithFields({ seniorities: [] });
        yield* saveWithFields({ seniorities: ['senior'] });

        const ids = yield* listedIds({ ...noFilters, grade: ['unknown'] });

        assert.deepEqual(ids, [noGradeId]);
      }).pipe(Effect.provide(Vacancies.layerWithoutDependencies)),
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
        const anywhereId = yield* vacancyService.save({
          ...remote,
          places: { ...remote.places, isRemoteFromAnywhere: true },
        });
        yield* vacancyService.save(remote);

        const ids = yield* listedIds({
          ...noFilters,
          workplace: ['remote'],
          anywhere: ['1'],
        });

        assert.deepEqual(ids, [anywhereId]);
      }).pipe(Effect.provide(Vacancies.layerWithoutDependencies)),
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
      }).pipe(Effect.provide(Vacancies.layerWithoutDependencies)),
    );
  });
});

describe('Vacancies.facets', () => {
  test('С5. Число у значения не зависит от своего фильтра', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        yield* vacancyService.save({
          ...newVacancy,
          postedAt: new Date('2026-12-10T08:00:00Z'),
        });
        yield* vacancyService.save({
          ...newVacancy,
          postedAt: new Date('2026-11-30T08:00:00Z'),
        });
        yield* vacancyService.save({
          ...newVacancy,
          postedAt: new Date('2026-12-10T09:00:00Z'),
          expiresAt: new Date('2026-12-10T10:00:00Z'),
        });
        yield* TestClock.setTime(Date.parse('2026-12-10T12:00:00Z'));
        const now = yield* DateTime.now;

        const page = yield* vacancyService.list(
          { ...noFilters, posted: ['1d'] },
          1,
          now,
        );
        const selected = yield* vacancyService.facets(
          { ...noFilters, posted: ['1d'] },
          now,
        );
        const unselected = yield* vacancyService.facets(noFilters, now);

        assert.equal(page.total, 1);
        assert.deepEqual(selected.posted, {
          '1d': 1,
          '3d': 1,
          '7d': 1,
          '30d': 2,
        });
        assert.deepEqual(selected.posted, unselected.posted);
      }).pipe(
        Effect.provide(Vacancies.layerWithoutDependencies),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  test('С5. Число у значения не зависит от своего фильтра: грейд и формат', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        yield* saveGradesAndWorkplaces();
        const now = yield* DateTime.now;

        const facets = yield* vacancyService.facets(
          { ...noFilters, grade: ['junior'] },
          now,
        );

        assert.equal(facets.grade['junior'], 1);
        assert.equal(facets.grade['middle'], 1);
        assert.deepEqual(facets.workplace, { remote: 1, hybrid: 0, onsite: 0 });
      }).pipe(Effect.provide(Vacancies.layerWithoutDependencies)),
    );
  });
});
