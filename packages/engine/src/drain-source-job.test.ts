import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type { Connector, DrainResult } from '@job-market/connectors';
import { Db, sourceRuns, sources } from '@job-market/db';
import type { NewSourceRow, SourceRow, SourceRunRow } from '@job-market/db';
import { asc, eq, like, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { handleDrainSourceJob } from './drain-source-job.ts';
import {
  failed,
  fakeConnector,
  memoryJobQueue,
  queryError,
  runDb,
  runWithTestEngine,
  succeeded,
} from './engine.test-utils.ts';
import type { MemoryJobQueue } from './engine.test-utils.ts';
import { EnqueueError } from './errors/index.ts';
import type { DrainSourceJob, MineJob } from './queues.ts';

const PREFIX = 'test_engine_job_';

const NOW = new Date('2026-11-20T12:00:00.000Z');
const FAR_NOW = new Date('2100-01-01T00:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DEADLINE = NOW.getTime() + 600_000;

let created = 0;

async function createSource(
  overrides: Partial<NewSourceRow> = {},
): Promise<SourceRow> {
  created += 1;
  const key = `${PREFIX}${String(created)}`;
  const [row] = await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .insert(sources)
        .values({
          connector: 'greenhouse',
          key,
          platform: 'geekjobs',
          name: key,
          intervalMinutes: 60,
          nextRunAt: sql`'infinity'`,
          ...overrides,
        })
        .returning();
    }),
  );
  assert.ok(row !== undefined);
  return row;
}

async function sourceRow(id: string): Promise<SourceRow> {
  const [row] = await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.select().from(sources).where(eq(sources.id, id));
    }),
  );
  assert.ok(row !== undefined);
  return row;
}

function plain(row: SourceRow): unknown {
  const { updatedAt: _updatedAt, ...rest } = row;
  return JSON.parse(JSON.stringify(rest));
}

async function assertChanged(
  previous: SourceRow,
  changes: Partial<SourceRow>,
): Promise<void> {
  const row = await sourceRow(previous.id);
  assert.deepEqual(plain(row), plain({ ...previous, ...changes }));
}

async function runsOf(
  source: Pick<SourceRow, 'id'>,
): Promise<
  readonly Pick<SourceRunRow, 'status' | 'inserted' | 'error' | 'startedAt'>[]
> {
  return runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .select({
          status: sourceRuns.status,
          inserted: sourceRuns.inserted,
          error: sourceRuns.error,
          startedAt: sourceRuns.startedAt,
        })
        .from(sourceRuns)
        .where(eq(sourceRuns.sourceId, source.id))
        .orderBy(asc(sourceRuns.finishedAt), asc(sourceRuns.id));
    }),
  );
}

function draining(result: () => DrainResult) {
  return fakeConnector('greenhouse', {
    drain: () => Effect.sync(result),
  });
}

const pending = (count: number): string[] =>
  Array.from({ length: count }, () => crypto.randomUUID());

type RunOptions = {
  readonly drainQueue?: MemoryJobQueue<DrainSourceJob>;
  readonly mineQueue?: MemoryJobQueue<MineJob>;
  readonly now?: Date;
};

const run = (
  source: Pick<SourceRow, 'id'>,
  connector: Connector,
  options: RunOptions = {},
) =>
  runWithTestEngine(
    handleDrainSourceJob({ sourceId: source.id, deadline: DEADLINE }),
    {
      now: options.now ?? NOW,
      connectors: [connector],
      ...(options.drainQueue === undefined
        ? {}
        : { drainQueue: options.drainQueue }),
      ...(options.mineQueue === undefined
        ? {}
        : { mineQueue: options.mineQueue }),
    },
  );

const firstMineJobs = (ids: readonly string[]): MineJob[] =>
  ids.map((publicationId) => ({
    publicationId,
    delaySeconds: 0,
    idempotencyKey: `${publicationId}:0`,
  }));

async function removeRows(): Promise<void> {
  await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      yield* db.delete(sources).where(like(sources.key, `${PREFIX}%`));
    }),
  );
}

before(removeRows);

after(removeRows);

describe('handleDrainSourceJob', () => {
  test('records the success, the run and queues mining of the new publications', async () => {
    const source = await createSource({
      consecutiveFailures: 2,
      lastError: 'HTTP 503',
    });
    const pendingIds = pending(3);
    const fake = draining(() => ({
      status: 'done',
      inserted: 3,
      pendingIds,
      cursor: { page: 1 },
    }));
    const mineQueue = memoryJobQueue<MineJob>();

    const result = await succeeded(run(source, fake.connector, { mineQueue }));

    assert.deepEqual(result, { status: 'done', inserted: 3 });
    assert.deepEqual(fake.drained, [{ deadline: DEADLINE }]);
    await assertChanged(source, {
      lastFetchedAt: NOW,
      lastSuccessAt: NOW,
      consecutiveFailures: 0,
      lastError: null,
    });
    assert.deepEqual(await runsOf(source), [
      { status: 'done', inserted: 3, error: null, startedAt: NOW },
    ]);
    assert.deepEqual(mineQueue.jobs, firstMineJobs(pendingIds));
  });

  test('a done drain without new publications does not call the mine queue', async () => {
    const source = await createSource();
    const fake = draining(() => ({
      status: 'done',
      inserted: 0,
      pendingIds: [],
      cursor: null,
    }));
    const mineQueue = memoryJobQueue<MineJob>();

    await succeeded(run(source, fake.connector, { mineQueue }));

    assert.deepEqual(mineQueue.batches, []);
  });

  test('a failed drain counts the failure, pauses the source and still mines what was read', async () => {
    const source = await createSource({
      consecutiveFailures: 2,
      lastError: 'HTTP 429',
    });
    const pendingIds = pending(2);
    const fake = draining(() => ({
      status: 'failed',
      inserted: 2,
      pendingIds,
      cursor: null,
      error: new Error('HTTP 503'),
    }));
    const drainQueue = memoryJobQueue<DrainSourceJob>();
    const mineQueue = memoryJobQueue<MineJob>();

    const result = await succeeded(
      run(source, fake.connector, { drainQueue, mineQueue, now: FAR_NOW }),
    );

    assert.deepEqual(result, { status: 'failed', inserted: 2 });
    await assertChanged(source, {
      lastFetchedAt: FAR_NOW,
      consecutiveFailures: 3,
      lastError: 'HTTP 503',
      nextRunAt: new Date(FAR_NOW.getTime() + 8 * HOUR_MS),
    });
    assert.deepEqual(drainQueue.jobs, []);
    assert.deepEqual(mineQueue.jobs, firstMineJobs(pendingIds));
    assert.deepEqual(await runsOf(source), [
      { status: 'failed', inserted: 2, error: 'HTTP 503', startedAt: FAR_NOW },
    ]);
  });

  test('an unfinished drain records only the fetch time and queues a continuation', async () => {
    const source = await createSource({
      consecutiveFailures: 1,
      lastError: 'HTTP 503',
      lastSuccessAt: new Date('2026-11-18T00:00:00.000Z'),
    });
    const fake = draining(() => ({
      status: 'more',
      inserted: 1,
      pendingIds: pending(1),
      cursor: { page: 1 },
    }));
    const drainQueue = memoryJobQueue<DrainSourceJob>();

    const result = await succeeded(run(source, fake.connector, { drainQueue }));

    assert.deepEqual(result, { status: 'requeued', inserted: 1 });
    await assertChanged(source, { lastFetchedAt: NOW });
    assert.deepEqual(
      drainQueue.jobs.map(({ sourceId, delaySeconds }) => ({
        sourceId,
        delaySeconds,
      })),
      [{ sourceId: source.id, delaySeconds: 60 }],
    );
    assert.deepEqual(await runsOf(source), [
      { status: 'more', inserted: 1, error: null, startedAt: NOW },
    ]);
  });

  test('continuations with different cursors get different keys, with the same — the same', async () => {
    const source = await createSource();
    let page = 1;
    const fake = draining(() => ({
      status: 'more',
      inserted: 0,
      pendingIds: [],
      cursor: { page },
    }));
    const drainQueue = memoryJobQueue<DrainSourceJob>();

    await succeeded(run(source, fake.connector, { drainQueue }));
    await succeeded(run(source, fake.connector, { drainQueue }));
    page = 2;
    await succeeded(run(source, fake.connector, { drainQueue }));

    const keys = drainQueue.jobs.map((job) => job.idempotencyKey);
    assert.equal(keys.length, 3);
    assert.equal(keys[0], keys[1]);
    assert.notEqual(keys[1], keys[2]);
  });

  test('skips a disabled source, a missing one and one without a registered connector', async () => {
    const disabled = await createSource({ enabled: false });
    const unregistered = await createSource({ connector: 'ashby' });
    const fake = fakeConnector('greenhouse');
    const skipped = { status: 'skipped', inserted: 0 };

    assert.deepEqual(await succeeded(run(disabled, fake.connector)), skipped);
    assert.deepEqual(
      await succeeded(run({ id: crypto.randomUUID() }, fake.connector)),
      skipped,
    );
    assert.deepEqual(
      await succeeded(run(unregistered, fake.connector)),
      skipped,
    );

    assert.deepEqual(fake.drained, []);
    await assertChanged(disabled, {});
    await assertChanged(unregistered, {});
    assert.deepEqual(await runsOf(disabled), []);
    assert.deepEqual(await runsOf(unregistered), []);
  });

  test('fails with the write failure of drain and leaves the source as it was', async () => {
    const source = await createSource({ consecutiveFailures: 1 });
    const writeError = queryError('insert into "publications"');
    const fake = fakeConnector('greenhouse', {
      drain: () => Effect.fail(writeError),
    });
    const mineQueue = memoryJobQueue<MineJob>();

    const error = await failed(run(source, fake.connector, { mineQueue }));

    assert.equal(error, writeError);
    await assertChanged(source, {});
    assert.deepEqual(mineQueue.jobs, []);
    assert.deepEqual(await runsOf(source), []);
  });

  test('fails when the continuation is not sent, with the schedule already written', async () => {
    const source = await createSource();
    const fake = draining(() => ({
      status: 'more',
      inserted: 0,
      pendingIds: [],
      cursor: { page: 1 },
    }));

    const error = await failed(
      run(source, fake.connector, {
        drainQueue: memoryJobQueue<DrainSourceJob>({ failOnBatch: 1 }),
      }),
    );

    assert.ok(error instanceof EnqueueError);
    await assertChanged(source, { lastFetchedAt: NOW });
  });

  test('fails when mining is not sent, with the schedule written and no continuation', async () => {
    const source = await createSource();
    const fake = draining(() => ({
      status: 'more',
      inserted: 1,
      pendingIds: pending(1),
      cursor: { page: 1 },
    }));
    const drainQueue = memoryJobQueue<DrainSourceJob>();

    const error = await failed(
      run(source, fake.connector, {
        drainQueue,
        mineQueue: memoryJobQueue<MineJob>({ failOnBatch: 1 }),
      }),
    );

    assert.ok(error instanceof EnqueueError);
    await assertChanged(source, { lastFetchedAt: NOW });
    assert.deepEqual(drainQueue.jobs, []);
  });
});
