import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, vacancies } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';
import { TestClock } from 'effect/testing';

import { Vacancies } from '../vacancies.ts';
import { runInRolledBackTransaction } from './db.test-utils.ts';
import { newVacancy } from './vacancy.test-utils.ts';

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

        const page = yield* vacancyService.list({ posted: [] }, 1, now);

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

        const page = yield* vacancyService.list({ posted: ['7d'] }, 1, now);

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

        const page = yield* vacancyService.list({ posted: ['1d'] }, 1, now);
        const selected = yield* vacancyService.facets({ posted: ['1d'] }, now);
        const unselected = yield* vacancyService.facets({ posted: [] }, now);

        assert.equal(page.total, 1);
        assert.deepEqual(selected.posted, {
          '1d': 1,
          '3d': 1,
          '7d': 1,
          '30d': 2,
        });
        assert.deepEqual(selected, unselected);
      }).pipe(
        Effect.provide(Vacancies.layerWithoutDependencies),
        Effect.provide(TestClock.layer()),
      ),
    );
  });
});
