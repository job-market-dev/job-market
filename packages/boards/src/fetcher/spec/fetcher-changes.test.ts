import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { pollAndParse } from '../../parser/spec/parser.test-utils.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import { greenhouseJob, pollBoard } from '../../spec/poll.test-utils.ts';
import {
  createBoardWithVacancies,
  providerVacanciesOf,
  updateProviderVacancy,
} from '../../spec/provider-vacancy.test-utils.ts';

describe('Fetcher.run changes', () => {
  test('С3. Без изменений — без разбора', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        const [parsed] = yield* pollAndParse(boardId, [
          greenhouseJob(1, 'Engineer'),
        ]);
        assert.ok(parsed?.status === 'done' && parsed.vacancyId !== null);

        const { fetch, sent } = yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer'),
        ]);

        const [row] = yield* providerVacanciesOf(boardId);
        assert.ok(row !== undefined);
        assert.equal(row.status, 'done');
        assert.equal(row.vacancyId, parsed.vacancyId);
        assert.equal(row.contentHash, parsed.contentHash);
        assert.deepEqual(sent, []);
        assert.deepEqual(fetch, {
          fetched: 1,
          inserted: 0,
          changed: 0,
          closed: 0,
          queued: 0,
        });
      }),
    );
  });

  test('С4. Упавшая получает второй шанс после правки', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        yield* pollBoard(boardId, [greenhouseJob(1, 'Engineer')]);
        const [polled] = yield* providerVacanciesOf(boardId);
        assert.ok(polled !== undefined);
        yield* updateProviderVacancy(polled.id, {
          status: 'failed',
          lastError: 'model timeout',
        });

        const { fetch, sent } = yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer', 'About Engineer, now remote'),
        ]);

        const [row] = yield* providerVacanciesOf(boardId);
        assert.ok(row !== undefined);
        assert.equal(row.status, 'pending');
        assert.equal(row.lastError, null);
        assert.notEqual(row.contentHash, polled.contentHash);
        assert.deepEqual(sent, [
          { providerVacancyId: row.id, contentHash: row.contentHash },
        ]);
        assert.deepEqual(fetch, {
          fetched: 1,
          inserted: 0,
          changed: 1,
          closed: 0,
          queued: 1,
        });
      }),
    );
  });
});
