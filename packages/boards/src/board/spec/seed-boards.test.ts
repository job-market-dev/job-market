import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, boards, companies } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';

const LIST_BOARDS = 83;
const EARLIER_BOARDS = [
  {
    name: 'Airbnb',
    provider: 'greenhouse',
    url: 'https://boards.greenhouse.io/airbnb',
    intervalMinutes: 1440,
  },
  {
    name: 'Ramp',
    provider: 'ashby',
    url: 'https://jobs.ashbyhq.com/ramp',
    intervalMinutes: 1440,
  },
];

describe('boards from migrations', () => {
  test('С1. Доски из списков подключены', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const db = yield* Db;
        const rows = yield* db
          .select({
            name: boards.name,
            provider: boards.provider,
            url: boards.url,
            intervalMinutes: boards.intervalMinutes,
            enabled: boards.enabled,
            companyId: boards.companyId,
            companyName: companies.name,
          })
          .from(boards)
          .innerJoin(companies, eq(companies.id, boards.companyId));

        assert.equal(rows.length, LIST_BOARDS + EARLIER_BOARDS.length);
        assert.equal(
          new Set(rows.map((row) => row.companyId)).size,
          rows.length,
        );
        for (const row of rows) assert.equal(row.companyName, row.name);

        const earlierUrls = new Set(EARLIER_BOARDS.map((board) => board.url));
        const listed = rows.filter((row) => !earlierUrls.has(row.url));
        assert.equal(listed.length, LIST_BOARDS);
        for (const row of listed) {
          assert.equal(row.intervalMinutes, 360);
          assert.equal(row.enabled, true);
        }

        for (const earlier of EARLIER_BOARDS) {
          const sameName = rows.filter((row) => row.name === earlier.name);
          assert.deepEqual(
            sameName.map(({ name, provider, url, intervalMinutes }) => ({
              name,
              provider,
              url,
              intervalMinutes,
            })),
            [earlier],
          );
        }

        const companyNames = yield* db
          .select({ name: companies.name })
          .from(companies);
        for (const earlier of EARLIER_BOARDS)
          assert.equal(
            companyNames.filter((company) => company.name === earlier.name)
              .length,
            1,
          );
      }),
    );
  });
});
