import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { pollAndParse } from '../../parser/spec/parser.test-utils.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  greenhouseJob,
  greenhouseResponding,
  pollBoard,
  pollBoardResponding,
} from '../../spec/poll.test-utils.ts';
import {
  createBoardWithVacancies,
  providerVacanciesOf,
  updateVacancy,
  vacancyClosingOf,
} from '../../spec/provider-vacancy.test-utils.ts';
import { BoardFetchError } from '../board-fetch-error.ts';

const MANUALLY_CLOSED_AT = new Date('2026-12-01T10:00:00Z');

describe('Fetcher.run closing', () => {
  test('С6. Пропавшая закрывается', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        const [a, b] = yield* pollAndParse(boardId, [
          greenhouseJob(1, 'Engineer'),
          greenhouseJob(2, 'Designer'),
        ]);
        assert.ok(typeof a?.vacancyId === 'string');
        assert.ok(typeof b?.vacancyId === 'string');

        const { fetch } = yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer'),
        ]);

        const [openRow, closedRow] = yield* providerVacanciesOf(boardId);
        assert.equal(openRow?.closedAt, null);
        assert.ok(closedRow?.closedAt instanceof Date);
        assert.deepEqual(yield* vacancyClosingOf(a.vacancyId), {
          closedAt: null,
          closedReason: null,
        });
        const closing = yield* vacancyClosingOf(b.vacancyId);
        assert.ok(closing.closedAt instanceof Date);
        assert.equal(closing.closedReason, 'gone');
        assert.equal(fetch.closed, 1);
      }),
    );
  });

  test('С7. Вернувшаяся открывается', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        const [, b, c] = yield* pollAndParse(boardId, [
          greenhouseJob(1, 'Engineer'),
          greenhouseJob(2, 'Designer'),
          greenhouseJob(3, 'Manager'),
        ]);
        assert.ok(typeof b?.vacancyId === 'string');
        assert.ok(typeof c?.vacancyId === 'string');
        yield* pollBoard(boardId, [greenhouseJob(1, 'Engineer')]);
        yield* updateVacancy(c.vacancyId, { closedReason: 'manual' });

        const { fetch } = yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer'),
          greenhouseJob(2, 'Designer'),
          greenhouseJob(3, 'Manager'),
        ]);

        const rows = yield* providerVacanciesOf(boardId);
        assert.deepEqual(
          rows.map((row) => row.closedAt),
          [null, null, null],
        );
        assert.deepEqual(yield* vacancyClosingOf(b.vacancyId), {
          closedAt: null,
          closedReason: null,
        });
        const manual = yield* vacancyClosingOf(c.vacancyId);
        assert.ok(manual.closedAt instanceof Date);
        assert.equal(manual.closedReason, 'manual');
        assert.equal(fetch.closed, 0);
      }),
    );
  });

  test('a vacancy closed manually keeps its reason and time when its row leaves the board', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        const [parsed] = yield* pollAndParse(boardId, [
          greenhouseJob(1, 'Engineer'),
        ]);
        assert.ok(typeof parsed?.vacancyId === 'string');
        yield* updateVacancy(parsed.vacancyId, {
          closedAt: MANUALLY_CLOSED_AT,
          closedReason: 'manual',
        });

        const { fetch } = yield* pollBoard(boardId, []);

        assert.deepEqual(yield* vacancyClosingOf(parsed.vacancyId), {
          closedAt: MANUALLY_CLOSED_AT,
          closedReason: 'manual',
        });
        assert.equal(fetch.closed, 1);
      }),
    );
  });

  test('С8. Сбой опроса ничего не закрывает', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        const parsed = yield* pollAndParse(boardId, [
          greenhouseJob(1, 'Engineer'),
          greenhouseJob(2, 'Designer'),
        ]);

        const error = yield* pollBoardResponding(
          boardId,
          greenhouseResponding('Internal Server Error', 500),
        ).pipe(Effect.flip);

        assert.ok(error instanceof BoardFetchError);
        const rows = yield* providerVacanciesOf(boardId);
        assert.deepEqual(
          rows.map((row) => row.closedAt),
          [null, null],
        );
        const closings = yield* Effect.forEach(
          parsed,
          (row) => vacancyClosingOf(row.vacancyId ?? ''),
          { concurrency: 1 },
        );
        assert.deepEqual(
          closings.map((closing) => closing.closedAt),
          [null, null],
        );
      }),
    );
  });
});
