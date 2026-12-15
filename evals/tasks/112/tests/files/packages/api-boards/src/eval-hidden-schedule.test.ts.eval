import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';

import { Db, boards, companies } from '@job-market/database';
import { eq, inArray } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';

import { BoardFetchError, BoardFetcher, runBoardPipeline } from './index.ts';

const NOW = new Date('2000-01-01T00:00:00Z');
const MINUTE = 60 * 1000;

const createdBoards: string[] = [];
const createdCompanies: string[] = [];

function onDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

type NewBoard = { enabled?: boolean; nextRunAt: Date; intervalMinutes?: number };

async function createBoards(specs: readonly NewBoard[]): Promise<{ id: string; url: string }[]> {
  return onDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const [company] = yield* db.insert(companies).values({ name: 'Eval company' }).returning({ id: companies.id });
      assert.ok(company);
      createdCompanies.push(company.id);
      const rows = yield* db
        .insert(boards)
        .values(
          specs.map((spec) => ({
            provider: 'greenhouse' as const,
            url: `https://boards.greenhouse.io/eval-${randomUUID()}`,
            name: 'Eval board',
            companyId: company.id,
            enabled: spec.enabled ?? true,
            nextRunAt: spec.nextRunAt,
            intervalMinutes: spec.intervalMinutes ?? 1440,
          })),
        )
        .returning({ id: boards.id, url: boards.url });
      createdBoards.push(...rows.map((row) => row.id));
      return rows;
    }),
  );
}

async function nextRunAt(id: string): Promise<Date> {
  const [row] = await onDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.select({ nextRunAt: boards.nextRunAt }).from(boards).where(eq(boards.id, id));
    }),
  );
  assert.ok(row);
  return row.nextRunAt;
}

function fetcherLayer(polled: string[], failing: ReadonlySet<string> = new Set()) {
  return Layer.succeed(
    BoardFetcher,
    BoardFetcher.of({
      fetchJobs: (board) => {
        polled.push(board.url);
        return failing.has(board.url)
          ? Effect.fail(new BoardFetchError({ provider: board.provider, url: board.url, cause: new Error('offline') }))
          : Effect.succeed([]);
      },
    }),
  );
}

function runAt(time: Date, polled: string[], failing?: ReadonlySet<string>) {
  return onDb(
    TestClock.setTime(time.getTime()).pipe(
      Effect.andThen(runBoardPipeline()),
      Effect.provide(fetcherLayer(polled, failing)),
      Effect.provide(TestClock.layer()),
    ),
  );
}

after(async () => {
  await onDb(
    Effect.gen(function* () {
      const db = yield* Db;
      if (createdBoards.length > 0) yield* db.delete(boards).where(inArray(boards.id, createdBoards));
      if (createdCompanies.length > 0) yield* db.delete(companies).where(inArray(companies.id, createdCompanies));
    }),
  );
});

describe('scheduled polling (issue #83)', () => {
  test('polls only enabled boards whose next_run_at has come and moves next_run_at by interval_minutes from Clock now', async () => {
    const [due, notDue, disabled] = await createBoards([
      { nextRunAt: new Date(NOW.getTime() - 5 * MINUTE), intervalMinutes: 60 },
      { nextRunAt: new Date(NOW.getTime() + 5 * MINUTE) },
      { nextRunAt: new Date(NOW.getTime() - 5 * MINUTE), enabled: false },
    ]);
    assert.ok(due && notDue && disabled);
    const polled: string[] = [];
    await runAt(NOW, polled);

    assert.ok(polled.includes(due.url), 'due board is polled');
    assert.ok(!polled.includes(notDue.url), 'board with next_run_at in the future is not polled');
    assert.ok(!polled.includes(disabled.url), 'disabled board is not polled');
    assert.equal((await nextRunAt(due.id)).getTime(), NOW.getTime() + 60 * MINUTE);
    assert.equal((await nextRunAt(notDue.id)).getTime(), NOW.getTime() + 5 * MINUTE);
  });

  test('a run takes at most a limit of boards, the oldest next_run_at first', async () => {
    const time = new Date('1990-01-01T00:00:00Z');
    const created = await createBoards(
      Array.from({ length: 150 }, (_, index) => ({ nextRunAt: new Date(time.getTime() - (index + 1) * MINUTE) })),
    );
    const polled: string[] = [];
    await runAt(time, polled);

    assert.ok(polled.length > 0, 'some boards are polled');
    assert.ok(polled.length < created.length, 'not all 150 due boards are polled in one run');
    const oldestFirst = [...created].reverse().map((board) => board.url);
    assert.deepEqual(new Set(polled), new Set(oldestFirst.slice(0, polled.length)));
  });

  test('two runs at the same time poll disjoint boards', async () => {
    const time = new Date('1980-01-01T00:00:00Z');
    await createBoards(
      Array.from({ length: 150 }, (_, index) => ({ nextRunAt: new Date(time.getTime() - (index + 1) * MINUTE) })),
    );
    const first: string[] = [];
    const second: string[] = [];
    await Promise.all([runAt(time, first), runAt(time, second)]);

    const overlap = first.filter((url) => second.includes(url));
    assert.deepEqual(overlap, []);
  });

  test('a failing board does not stop the others and waits for its next run', async () => {
    const time = new Date('1975-01-01T00:00:00Z');
    const [failing, healthy] = await createBoards([
      { nextRunAt: new Date(time.getTime() - 2 * MINUTE), intervalMinutes: 30 },
      { nextRunAt: new Date(time.getTime() - 1 * MINUTE) },
    ]);
    assert.ok(failing && healthy);
    const polled: string[] = [];
    await runAt(time, polled, new Set([failing.url]));

    assert.ok(polled.includes(failing.url));
    assert.ok(polled.includes(healthy.url), 'the other board is still polled');
    assert.equal((await nextRunAt(failing.id)).getTime(), time.getTime() + 30 * MINUTE);
  });
});
