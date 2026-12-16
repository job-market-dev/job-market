import { Effect } from 'effect';
import { TestClock } from 'effect/testing';

import { createBoardWithVacancies } from './provider-vacancy.test-utils.ts';
import { contentHashOf } from './provider-vacancy/provider-vacancy.ts';
import type { BoardProviderVacancy } from './provider-vacancy/provider-vacancy.ts';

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
): typeof BoardProviderVacancy.Type {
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
