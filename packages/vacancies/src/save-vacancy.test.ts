import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { Db, vacancies } from '@job-market/database';
import { inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import {
  deleteSavedVacancies,
  runOnTestDb,
  saveTestVacancy,
  vacancyDraft,
} from './vacancy.test-utils.ts';

after(deleteSavedVacancies);

function matchesWeighted(vacancyId: string, query: string) {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const [row] = yield* db
        .select({
          matches: sql<boolean>`${vacancies.searchVector} @@ to_tsquery('english', ${query})`,
        })
        .from(vacancies)
        .where(inArray(vacancies.id, [vacancyId]));
      return row?.matches;
    }),
  );
}

describe('saveVacancy', () => {
  test('weights the title A, the company B, the extracted sections C and the source description D', async () => {
    const vacancyId = await runOnTestDb(saveTestVacancy(vacancyDraft));

    const matches = await Promise.all(
      [
        'platform:A',
        'quokkasoft:B',
        'quokkasoft:A',
        'observability:C',
        'sabbatical:C',
        'kubernetes:D',
        'kubernetes:C',
      ].map((query) => matchesWeighted(vacancyId, query)),
    );

    assert.deepEqual(matches, [true, true, false, true, true, true, false]);
  });
});
