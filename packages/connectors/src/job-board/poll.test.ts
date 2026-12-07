import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { selectFresh } from './poll.ts';

const at = (date: string): Date => new Date(date);

describe('selectFresh', () => {
  test('without a cursor takes every job and moves the cursor to the latest, in UTC', () => {
    const jobs = [
      '2022-11-03T10:00:00-04:00',
      '2026-10-20T10:00:00Z',
      '2026-11-24T10:00:00Z',
    ];

    const result = selectFresh(jobs, null, at);

    assert.deepEqual(result.fresh, jobs);
    assert.deepEqual(result.cursor, {
      publishedAfter: '2026-11-24T10:00:00.000Z',
    });
  });

  test('with a cursor takes only jobs published after it', () => {
    const result = selectFresh(
      ['2026-11-24T11:59:00Z', '2026-11-24T12:00:00Z', '2026-11-25T09:30:00Z'],
      { publishedAfter: '2026-11-24T12:00:00.000Z' },
      at,
    );

    assert.deepEqual(result.fresh, ['2026-11-25T09:30:00Z']);
    assert.deepEqual(result.cursor, {
      publishedAfter: '2026-11-25T09:30:00.000Z',
    });
  });

  test('compares moments, not strings, across time zones', () => {
    const result = selectFresh(
      ['2026-11-24T23:30:00-05:00'],
      { publishedAfter: '2026-11-25T04:00:00.000Z' },
      at,
    );

    assert.deepEqual(result.fresh, ['2026-11-24T23:30:00-05:00']);
    assert.deepEqual(result.cursor, {
      publishedAfter: '2026-11-25T04:30:00.000Z',
    });
  });

  test('keeps the milliseconds of an offset date in the cursor', () => {
    const result = selectFresh(['2026-07-30T21:04:56.462+00:00'], null, at);

    assert.deepEqual(result.cursor, {
      publishedAfter: '2026-07-30T21:04:56.462Z',
    });
  });

  test('an empty list keeps the cursor, or gives none without one', () => {
    const cursor = { publishedAfter: '2026-11-24T12:00:00.000Z' };

    assert.deepEqual(selectFresh([], cursor, at), { fresh: [], cursor });
    assert.deepEqual(selectFresh([], null, at), { fresh: [], cursor: null });
  });
});
