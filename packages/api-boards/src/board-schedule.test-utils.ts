import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { Db, boards, companies, rawJobs } from '@job-market/database';
import { eq, inArray } from 'drizzle-orm';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';

// Время тестов — задолго до досок, которые миграции и другие тесты заводят с `next_run_at = now()`:
// такие доски не попадают в выборку.
export const NOW = Date.parse('2001-01-01T12:00:00Z');
export const MINUTE = 60_000;
export const DAY = 1440 * MINUTE;

export function runOnTestDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

export function runAt<A, E>(
  timeMs: number,
  effect: Effect.Effect<A, E, Db>,
): Promise<A> {
  return runOnTestDb(
    TestClock.setTime(timeMs).pipe(
      Effect.andThen(effect),
      Effect.provide(TestClock.layer()),
    ),
  );
}

let createdBoardIds: string[] = [];
let createdCompanyIds: string[] = [];

export type TestBoard = { readonly id: string; readonly url: string };

export function createBoard({
  nextRunAt,
  enabled = true,
  intervalMinutes = 1440,
}: {
  readonly nextRunAt: number;
  readonly enabled?: boolean;
  readonly intervalMinutes?: number;
}): Promise<TestBoard> {
  const nextRunAtDate = new Date(nextRunAt);
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const url = `https://boards.greenhouse.io/test-${randomUUID()}`;
      const [company] = yield* db
        .insert(companies)
        .values({ name: 'Test company' })
        .returning({ id: companies.id });
      assert.ok(company !== undefined);
      createdCompanyIds.push(company.id);
      const [board] = yield* db
        .insert(boards)
        .values({
          provider: 'greenhouse',
          url,
          name: 'Test board',
          companyId: company.id,
          enabled,
          intervalMinutes,
          nextRunAt: nextRunAtDate,
        })
        .returning({ id: boards.id });
      assert.ok(board !== undefined);
      createdBoardIds.push(board.id);
      return { id: board.id, url };
    }),
  );
}

export function nextRunAtOf(boardId: string): Promise<number | undefined> {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const [row] = yield* db
        .select({ nextRunAt: boards.nextRunAt })
        .from(boards)
        .where(eq(boards.id, boardId));
      return row?.nextRunAt.getTime();
    }),
  );
}

export function deleteCreatedBoards(): Promise<void> {
  const boardIds = createdBoardIds;
  const companyIds = createdCompanyIds;
  createdBoardIds = [];
  createdCompanyIds = [];
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      if (boardIds.length > 0) {
        yield* db.delete(rawJobs).where(inArray(rawJobs.boardId, boardIds));
        yield* db.delete(boards).where(inArray(boards.id, boardIds));
      }
      if (companyIds.length > 0)
        yield* db.delete(companies).where(inArray(companies.id, companyIds));
    }),
  );
}
