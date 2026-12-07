import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';

import { Db, sources } from '@job-market/db';
import type { NewSourceRow, SourceRow } from '@job-market/db';
import { like } from 'drizzle-orm';
import { Effect } from 'effect';

import {
  failed,
  fakeConnector,
  memoryJobQueue,
  runDb,
  runWithTestEngine,
  succeeded,
} from './engine.test-utils.ts';
import type { MemoryJobQueue } from './engine.test-utils.ts';
import { TickEnqueueError } from './errors/index.ts';
import type { DrainSourceJob } from './queues.ts';
import { spreadDelay } from './schedule.ts';
import { tick } from './tick.ts';

const PREFIX = 'test_engine_tick_';

const NOW = new Date('2002-01-01T05:15:00.000Z');
const MINUTE_MS = 60 * 1000;
const minutesFromNow = (minutes: number): Date =>
  new Date(NOW.getTime() + minutes * MINUTE_MS);

let created = 0;

function sourceValues(overrides: Partial<NewSourceRow> = {}): NewSourceRow {
  created += 1;
  const key = `${PREFIX}${String(created)}`;
  return {
    connector: 'greenhouse',
    key,
    platform: 'geekjobs',
    name: key,
    intervalMinutes: 60,
    nextRunAt: minutesFromNow(-15),
    ...overrides,
  };
}

async function createSources(
  rows: readonly NewSourceRow[],
): Promise<readonly SourceRow[]> {
  return runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .insert(sources)
        .values([...rows])
        .returning();
    }),
  );
}

async function runTimes(): Promise<Map<string, Date>> {
  const rows = await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .select({ id: sources.id, nextRunAt: sources.nextRunAt })
        .from(sources)
        .where(like(sources.key, `${PREFIX}%`));
    }),
  );
  return new Map(rows.map((row) => [row.id, row.nextRunAt]));
}

const greenhouseOnly = [fakeConnector('greenhouse').connector];

const runTick = (queue: MemoryJobQueue<DrainSourceJob>) =>
  runWithTestEngine(tick(), {
    now: NOW,
    connectors: greenhouseOnly,
    drainQueue: queue,
  });

const sortedIds = (ids: Iterable<string>): string[] => [...ids].toSorted();

async function removeRows(): Promise<void> {
  await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      yield* db.delete(sources).where(like(sources.key, `${PREFIX}%`));
    }),
  );
}

beforeEach(removeRows);

after(removeRows);

describe('tick', () => {
  test('queues a job for each due source and moves its next run, leaving the rest', async () => {
    const due = await createSources([
      sourceValues({ nextRunAt: minutesFromNow(-60) }),
      sourceValues({ nextRunAt: NOW }),
      sourceValues({ intervalMinutes: 1440 }),
    ]);
    const rest = await createSources([
      sourceValues({ enabled: false }),
      sourceValues({ nextRunAt: minutesFromNow(60) }),
      sourceValues({ connector: 'ashby' }),
    ]);
    const before = await runTimes();
    const queue = memoryJobQueue<DrainSourceJob>();

    const result = await succeeded(runTick(queue));

    assert.deepEqual(result, { due: 3, enqueued: 3 });
    assert.deepEqual(
      queue.jobs.toSorted((a, b) => a.sourceId.localeCompare(b.sourceId)),
      due
        .map((source) => ({
          sourceId: source.id,
          delaySeconds: spreadDelay(source.id),
          idempotencyKey: `${source.id}:2002-01-01T05:15:00.000Z`,
        }))
        .toSorted((a, b) => a.sourceId.localeCompare(b.sourceId)),
    );
    const moved = await runTimes();
    for (const source of due) {
      assert.deepEqual(
        moved.get(source.id),
        minutesFromNow(source.intervalMinutes),
      );
    }
    for (const source of rest) {
      assert.deepEqual(moved.get(source.id), before.get(source.id));
    }
  });

  test('two ticks at once queue each due source once', async () => {
    const due = await createSources([
      sourceValues(),
      sourceValues(),
      sourceValues(),
    ]);
    const queue = memoryJobQueue<DrainSourceJob>();

    const results = await Promise.all([
      succeeded(runTick(queue)),
      succeeded(runTick(queue)),
    ]);
    const repeat = await succeeded(runTick(queue));

    assert.equal(
      results.reduce((sum, result) => sum + result.due, 0),
      3,
    );
    assert.deepEqual(repeat, { due: 0, enqueued: 0 });
    assert.deepEqual(
      sortedIds(queue.jobs.map((job) => job.sourceId)),
      sortedIds(due.map((source) => source.id)),
    );
  });

  test('a backlog over the limit goes in batches of 100, the latest next runs to the next tick', async () => {
    const backlog = await createSources(
      Array.from({ length: 2500 }, (_, index) =>
        sourceValues({ nextRunAt: minutesFromNow(-2500 + index) }),
      ),
    );
    const first = memoryJobQueue<DrainSourceJob>();
    const second = memoryJobQueue<DrainSourceJob>();

    const firstResult = await succeeded(runTick(first));
    const secondResult = await succeeded(runTick(second));

    assert.deepEqual(firstResult, { due: 2000, enqueued: 2000 });
    assert.deepEqual(
      first.batches,
      Array.from({ length: 20 }, () => 100),
    );
    assert.deepEqual(secondResult, { due: 500, enqueued: 500 });
    assert.deepEqual(second.batches, [100, 100, 100, 100, 100]);
    assert.deepEqual(
      sortedIds(second.jobs.map((job) => job.sourceId)),
      sortedIds(backlog.slice(2000).map((source) => source.id)),
    );
  });

  test('a failed batch returns its sources and the later ones to the next tick', async () => {
    await createSources(
      Array.from({ length: 500 }, (_, index) =>
        sourceValues({ nextRunAt: minutesFromNow(-1000 + index) }),
      ),
    );
    const before = await runTimes();
    const failing = memoryJobQueue<DrainSourceJob>({ failOnBatch: 3 });

    const error = await failed(runTick(failing));

    assert.ok(error instanceof TickEnqueueError);
    assert.equal(
      error.message,
      'Enqueueing drain jobs failed: 200 of 500 sent, 300 sources returned to the next tick',
    );
    assert.deepEqual(failing.batches, [100, 100, 100]);
    assert.equal(failing.jobs.length, 200);
    const sent = new Set(failing.jobs.map((job) => job.sourceId));
    const afterFailure = await runTimes();
    const returned = [...before.keys()].filter((id) => !sent.has(id));
    for (const id of returned) {
      assert.deepEqual(afterFailure.get(id), before.get(id));
    }
    for (const id of sent) {
      assert.deepEqual(afterFailure.get(id), minutesFromNow(60));
    }

    const next = memoryJobQueue<DrainSourceJob>();
    const retry = await succeeded(runTick(next));

    assert.deepEqual(retry, { due: 300, enqueued: 300 });
    assert.deepEqual(
      sortedIds(next.jobs.map((job) => job.sourceId)),
      sortedIds(returned),
    );
  });
});
