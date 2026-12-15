import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import {
  DAY,
  MINUTE,
  NOW,
  createBoard,
  deleteCreatedBoards,
  nextRunAtOf,
  runAt,
} from './board-schedule.test-utils.ts';
import { claimDueBoards } from './board-schedule.ts';

afterEach(deleteCreatedBoards);

describe('claimDueBoards', () => {
  test('takes enabled due boards oldest first and moves them an interval past now', async () => {
    const hourAgo = await createBoard({
      nextRunAt: NOW - 60 * MINUTE,
      intervalMinutes: 60,
    });
    const dayAgo = await createBoard({ nextRunAt: NOW - DAY });
    const dueNow = await createBoard({ nextRunAt: NOW, intervalMinutes: 15 });
    const future = await createBoard({ nextRunAt: NOW + MINUTE });
    const disabled = await createBoard({
      nextRunAt: NOW - 2 * DAY,
      enabled: false,
    });

    const claimed = await runAt(NOW, claimDueBoards(10));

    assert.deepEqual(
      claimed.map((board) => board.id),
      [dayAgo.id, hourAgo.id, dueNow.id],
    );
    assert.deepEqual(
      await Promise.all(
        [dayAgo, hourAgo, dueNow].map((board) => nextRunAtOf(board.id)),
      ),
      [NOW + DAY, NOW + 60 * MINUTE, NOW + 15 * MINUTE],
    );
    assert.equal(await nextRunAtOf(future.id), NOW + MINUTE);
    assert.equal(await nextRunAtOf(disabled.id), NOW - 2 * DAY);
  });

  test('takes no more than the limit, the oldest first', async () => {
    const newest = await createBoard({ nextRunAt: NOW - MINUTE });
    const oldest = await createBoard({ nextRunAt: NOW - 3 * MINUTE });
    const middle = await createBoard({ nextRunAt: NOW - 2 * MINUTE });

    const claimed = await runAt(NOW, claimDueBoards(2));

    assert.deepEqual(
      claimed.map((board) => board.id),
      [oldest.id, middle.id],
    );
    assert.equal(await nextRunAtOf(newest.id), NOW - MINUTE);
  });

  test('two concurrent claims take disjoint boards', async () => {
    const due = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        createBoard({ nextRunAt: NOW - (i + 1) * MINUTE }),
      ),
    );

    const [first, second] = await Promise.all([
      runAt(NOW, claimDueBoards(4)),
      runAt(NOW, claimDueBoards(4)),
    ]);
    const firstIds = first.map((board) => board.id);
    const secondIds = second.map((board) => board.id);

    assert.ok(firstIds.every((id) => !secondIds.includes(id)));
    assert.deepEqual(
      [...firstIds, ...secondIds].toSorted(),
      due.map((board) => board.id).toSorted(),
    );
  });
});
