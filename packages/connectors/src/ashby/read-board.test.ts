import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { drainedAt } from '../connector.test-utils.ts';
import type { SourceRead } from '../contract.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import type { AshbyJob } from './ashby-boards.ts';
import { AshbyRequestError } from './ashby-request-error.ts';
import { Ashby } from './ashby.ts';
import {
  ashbyJob,
  ashbyReading,
  fakeAshbyBoards,
} from './fake-ashby.test-utils.ts';
import type { FakeAshbyBoards } from './fake-ashby.test-utils.ts';

const NOW = new Date('2026-11-25T12:00:00.000Z');
const CONFIG = { company: 'Perplexity' };

const job = (
  id: string,
  publishedAt: string,
  overrides: Partial<AshbyJob> = {},
): AshbyJob =>
  ashbyJob({
    id,
    jobUrl: `https://jobs.ashbyhq.com/Perplexity/${id}`,
    publishedAt,
    ...overrides,
  });

const board = (jobs: readonly AshbyJob[]): FakeAshbyBoards =>
  fakeAshbyBoards(new Map([['perplexity', jobs]]));

type Options = { readonly key?: string; readonly config?: unknown };

async function drain(
  boards: FakeAshbyBoards,
  cursor: unknown,
  options: Options = {},
) {
  return drainedAt(
    Ashby,
    ashbyReading(boards),
    {
      connector: 'ashby',
      key: options.key ?? 'perplexity',
      config: options.config ?? CONFIG,
      cursor,
    },
    { now: NOW },
  );
}

async function readOk(
  boards: FakeAshbyBoards,
  cursor: BoardCursor | null,
  options: Options = {},
): Promise<SourceRead> {
  const { result, batch } = await drain(boards, cursor, options);
  assert.equal(result.status, 'done');
  assert.ok(batch !== undefined, 'nothing is written');
  return { publications: batch.publications, cursor: result.cursor };
}

const ids = (result: SourceRead): string[] =>
  result.publications.map((publication) => publication.externalId);

describe('Ashby reading', () => {
  test('without a cursor takes every listed job, older than the depth too', async () => {
    const result = await readOk(
      board([
        job('old', '2025-03-01T10:00:00.000+00:00'),
        job('hidden', '2026-11-20T10:00:00.000+00:00', { listed: false }),
        job('new', '2026-11-24T10:00:00.000+00:00'),
      ]),
      null,
    );

    assert.deepEqual(ids(result), ['perplexity/old', 'perplexity/new']);
    assert.deepEqual(result.cursor, {
      publishedAfter: '2026-11-24T10:00:00.000Z',
    });
  });

  test('a hidden job newer than the cursor is not taken and does not move the cursor', async () => {
    const cursor = { publishedAfter: '2026-11-24T12:00:00.000Z' };

    const result = await readOk(
      board([
        job('seen', '2026-11-24T11:00:00.000+00:00'),
        job('hidden', '2026-11-25T09:00:00.000+00:00', { listed: false }),
      ]),
      cursor,
    );

    assert.deepEqual(result, { publications: [], cursor });
  });

  test('maps a job to a publication with the company from the config as its author', async () => {
    const result = await readOk(board([ashbyJob()]), null);

    const [publication] = result.publications;
    assert.equal(
      publication?.externalId,
      'perplexity/d5bc2302-202f-4596-9c4d-8720d1e79064',
    );
    assert.equal(
      publication.url,
      'https://jobs.ashbyhq.com/Perplexity/d5bc2302-202f-4596-9c4d-8720d1e79064',
    );
    assert.deepEqual(
      publication.publishedAt,
      new Date('2026-07-30T21:04:56.462Z'),
    );
    assert.deepEqual(publication.author, {
      externalId: 'perplexity',
      name: 'Perplexity',
      url: 'https://jobs.ashbyhq.com/perplexity',
      headline: null,
    });
    assert.deepEqual(publication.payload, {
      title: 'Product Marketing Manager, Partnerships',
      location: 'San Francisco',
      secondaryLocations: ['New York City'],
      department: 'Marketing & Communications',
      team: 'Marketing & Communications',
      employmentType: 'FullTime',
      workplaceType: 'Hybrid',
      compensation: '$190K – $250K • Offers Equity',
    });
  });

  test('reads the board by the source key as written, ids take it in lower case', async () => {
    const boards = fakeAshbyBoards(
      new Map([['SKELAR', [ashbyJob({ id: 'a1' })]]]),
    );

    const result = await readOk(boards, null, {
      key: 'SKELAR',
      config: { company: 'SKELAR' },
    });

    assert.deepEqual(boards.boards, ['SKELAR']);
    assert.equal(result.publications[0]?.externalId, 'skelar/a1');
    assert.equal(result.publications[0].author?.externalId, 'skelar');
    assert.equal(
      result.publications[0].author.url,
      'https://jobs.ashbyhq.com/skelar',
    );
  });

  test('a config with an unknown field fails without reading the board', async () => {
    const boards = board([ashbyJob()]);

    const { result, batch } = await drain(boards, null, {
      config: { company: 'Perplexity', board: 'perplexity' },
    });

    assert.equal(result.status, 'failed');
    assert.equal(batch, undefined);
    assert.deepEqual(boards.boards, []);
  });

  test('a failed board fails the poll, writes nothing and keeps the cursor', async () => {
    const cursor = { publishedAfter: '2026-11-20T10:00:00.000Z' };

    const { result, batch } = await drain(
      fakeAshbyBoards(new Map([['perplexity', [ashbyJob()]]]), {
        failOnCall: 1,
      }),
      cursor,
    );

    assert.equal(result.status, 'failed');
    assert.ok(result.error instanceof AshbyRequestError);
    assert.deepEqual(result.cursor, cursor);
    assert.equal(batch, undefined);
  });
});
