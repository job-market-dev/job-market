import assert from 'node:assert/strict';

import { Db, boardPolls, boards } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';

import { contentHashOf } from '../provider-vacancy/functions.ts';
import type { NewProviderVacancy } from '../provider-vacancy/schemas.ts';
import { createBoardWithVacancies } from './provider-vacancy.test-utils.ts';

export const NOW = new Date('2000-01-01T00:00:00Z');

export function minutesFrom(time: Date, minutes: number): Date {
  return new Date(time.getTime() + minutes * 60 * 1000);
}

export function runAt<A, E, R>(time: Date, effect: Effect.Effect<A, E, R>) {
  return TestClock.setTime(time.getTime()).pipe(
    Effect.andThen(effect),
    Effect.provide(TestClock.layer()),
  );
}

export function createDueBoard(
  schedule: Parameters<typeof createBoardWithVacancies>[1] = {},
) {
  return createBoardWithVacancies([], {
    nextRunAt: minutesFrom(NOW, -60),
    ...schedule,
  });
}

export function boardVacancy(
  externalId: string,
  title: string,
): NewProviderVacancy {
  const fields = {
    url: `https://careers.example.com/${externalId}`,
    title,
    locations: ['Berlin, Germany'],
    content: `About ${title}`,
    publishedAt: new Date('2026-12-01T10:00:00Z'),
    expiresAt: null,
    workplace: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
  };
  return {
    ...fields,
    externalId,
    raw: { id: externalId },
    contentHash: contentHashOf(fields),
  };
}

export const boardOf = Effect.fn('boardOf')(function* (boardId: string) {
  const db = yield* Db;
  const [board] = yield* db.select().from(boards).where(eq(boards.id, boardId));
  assert.ok(board !== undefined);
  return board;
});

export const pollsOf = Effect.fn('pollsOf')(function* (boardId: string) {
  const db = yield* Db;
  return yield* db
    .select()
    .from(boardPolls)
    .where(eq(boardPolls.boardId, boardId))
    .orderBy(boardPolls.startedAt);
});
