import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, vacancies } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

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
      }).pipe(Effect.provide(Vacancies.layerWithoutDependencies)),
    );
  });
});
