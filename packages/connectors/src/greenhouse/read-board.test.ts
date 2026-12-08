import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { drainedAt } from '../connector.test-utils.ts';
import type { SourceRead } from '../contract.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import {
  fakeGreenhouseBoards,
  greenhouseJob,
  greenhouseReading,
} from './fake-greenhouse.test-utils.ts';
import type { FakeGreenhouseBoards } from './fake-greenhouse.test-utils.ts';
import type { GreenhouseJob } from './greenhouse-boards.ts';
import { GreenhouseRequestError } from './greenhouse-request-error.ts';
import { Greenhouse } from './greenhouse.ts';

const NOW = new Date('2026-11-25T12:00:00.000Z');

const job = (
  id: number,
  firstPublished: string | null,
  overrides: Partial<GreenhouseJob> = {},
): GreenhouseJob =>
  greenhouseJob({
    id,
    absoluteUrl: `https://job-boards.greenhouse.io/wrike/jobs/${String(id)}`,
    firstPublished,
    ...overrides,
  });

const board = (jobs: readonly GreenhouseJob[]): FakeGreenhouseBoards =>
  fakeGreenhouseBoards(new Map([['wrike', jobs]]));

async function drain(
  boards: FakeGreenhouseBoards,
  cursor: unknown,
  config: unknown = {},
) {
  return drainedAt(
    Greenhouse,
    greenhouseReading(boards),
    { connector: 'greenhouse', key: 'wrike', config, cursor },
    { now: NOW },
  );
}

async function readOk(
  boards: FakeGreenhouseBoards,
  cursor: BoardCursor | null,
): Promise<SourceRead> {
  const { result, batch } = await drain(boards, cursor);
  assert.equal(result.status, 'done');
  assert.ok(batch !== undefined, 'nothing is written');
  return { publications: batch.publications, cursor: result.cursor };
}

const ids = (result: SourceRead): string[] =>
  result.publications.map((publication) => publication.externalId);

describe('Greenhouse reading', () => {
  test('without a cursor takes every job of the board, older than the depth too', async () => {
    const result = await readOk(
      board([
        job(1, '2025-03-01T10:00:00-05:00'),
        job(2, '2026-11-24T10:00:00Z'),
      ]),
      null,
    );

    assert.deepEqual(ids(result), ['wrike/1', 'wrike/2']);
    assert.deepEqual(result.cursor, {
      publishedAfter: '2026-11-24T10:00:00.000Z',
    });
  });

  test('with a cursor takes only jobs published after it and moves the cursor to them', async () => {
    const result = await readOk(
      board([
        job(1, '2026-11-24T11:59:00Z'),
        job(2, '2026-11-24T12:00:00Z'),
        job(3, '2026-11-25T09:30:00Z'),
      ]),
      { publishedAfter: '2026-11-24T12:00:00.000Z' },
    );

    assert.deepEqual(ids(result), ['wrike/3']);
    assert.deepEqual(result.cursor, {
      publishedAfter: '2026-11-25T09:30:00.000Z',
    });
  });

  test('without first_published the date is updated_at', async () => {
    const result = await readOk(
      board([job(1, null, { updatedAt: '2026-11-20T08:00:00-05:00' })]),
      null,
    );

    assert.deepEqual(
      result.publications[0]?.publishedAt,
      new Date('2026-11-20T13:00:00.000Z'),
    );
  });

  test('maps a job to a publication with the company as its author', async () => {
    const result = await readOk(board([greenhouseJob()]), null);

    const [publication] = result.publications;
    assert.equal(publication?.externalId, 'wrike/4664056005');
    assert.equal(
      publication.url,
      'https://job-boards.greenhouse.io/wrike/jobs/4664056005',
    );
    assert.deepEqual(publication.author, {
      externalId: 'wrike',
      name: 'Wrike',
      url: 'https://job-boards.greenhouse.io/wrike',
      headline: null,
    });
    assert.deepEqual(publication.payload, {
      title: 'Account Development Manager',
      location: 'Prague',
      departments: ['3210 Expand EMEA'],
      offices: ['Czech Republic'],
      requisitionId: '222',
      updatedAt: '2026-11-04T07:16:11-05:00',
      language: 'en',
    });
  });

  test('a job without a company name has no author', async () => {
    const result = await readOk(
      board([greenhouseJob({ companyName: null })]),
      null,
    );

    assert.equal(result.publications[0]?.author, null);
  });

  test('a cursor of another shape is the first poll', async () => {
    const result = await readOk(board([job(1, '2025-03-01T10:00:00Z')]), {
      publishedAfter: 'yesterday',
    });

    assert.deepEqual(ids(result), ['wrike/1']);
  });

  test('a config with an unknown field fails without reading the board and keeps the cursor', async () => {
    const boards = board([greenhouseJob()]);
    const cursor = { publishedAfter: '2026-11-20T10:00:00.000Z' };

    const { result, batch } = await drain(boards, cursor, {
      board: 'ahrefsjobs',
    });

    assert.equal(result.status, 'failed');
    assert.deepEqual(result.cursor, cursor);
    assert.equal(batch, undefined);
    assert.deepEqual(boards.boards, []);
  });

  test('a failed board fails the poll, writes nothing and keeps the cursor', async () => {
    const cursor = { publishedAfter: '2026-11-20T10:00:00.000Z' };

    const { result, batch } = await drain(
      fakeGreenhouseBoards(new Map([['wrike', [greenhouseJob()]]]), {
        failOnCall: 1,
      }),
      cursor,
    );

    assert.equal(result.status, 'failed');
    assert.ok(result.error instanceof GreenhouseRequestError);
    assert.deepEqual(result.cursor, cursor);
    assert.equal(batch, undefined);
  });
});
