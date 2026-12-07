import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Exit, Option } from 'effect';

import type { SourceRead } from '../contract.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import { AshbyBoards } from './ashby-boards.ts';
import type { AshbyJob } from './ashby-boards.ts';
import { AshbyRequestError } from './ashby-request-error.ts';
import { ashbyJob, fakeAshbyBoards } from './fake-ashby.test-utils.ts';
import type { FakeAshbyBoards } from './fake-ashby.test-utils.ts';
import { readBoard } from './read-board.ts';
import type { AshbyConfig } from './read-board.ts';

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

type Options = { readonly key?: string; readonly config?: AshbyConfig };

function read(
  boards: FakeAshbyBoards,
  cursor: BoardCursor | null,
  options: Options = {},
): Promise<Exit.Exit<SourceRead<BoardCursor>, AshbyRequestError>> {
  return Effect.runPromiseExit(
    readBoard({
      key: options.key ?? 'perplexity',
      config: options.config ?? { company: 'Perplexity' },
      cursor,
      since: new Date('2026-11-18T12:00:00.000Z'),
    }).pipe(Effect.provideService(AshbyBoards, boards)),
  );
}

async function readOk(
  boards: FakeAshbyBoards,
  cursor: BoardCursor | null,
  options: Options = {},
): Promise<SourceRead<BoardCursor>> {
  const exit = await read(boards, cursor, options);
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

const ids = (result: SourceRead<BoardCursor>): string[] =>
  result.publications.map((publication) => publication.externalId);

describe('readBoard of ashby', () => {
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

  test('reads the board from config as written, ids take it in lower case', async () => {
    const boards = fakeAshbyBoards(
      new Map([
        ['SKELAR', [ashbyJob({ id: 'a1' })]],
        ['perplexity', [ashbyJob()]],
      ]),
    );

    const fromConfig = await readOk(boards, null, {
      key: 'skelar',
      config: { company: 'SKELAR', board: 'SKELAR' },
    });
    await readOk(boards, null);

    assert.deepEqual(boards.boards, ['SKELAR', 'perplexity']);
    assert.equal(fromConfig.publications[0]?.externalId, 'skelar/a1');
    assert.equal(fromConfig.publications[0].author?.externalId, 'skelar');
    assert.equal(
      fromConfig.publications[0].author.url,
      'https://jobs.ashbyhq.com/skelar',
    );
  });

  test('fails with the error of the board', async () => {
    const exit = await read(
      fakeAshbyBoards(new Map([['perplexity', [ashbyJob()]]]), {
        failOnCall: 1,
      }),
      null,
    );

    assert.ok(Exit.isFailure(exit));
    const error = Option.getOrUndefined(Exit.findErrorOption(exit));
    assert.ok(error instanceof AshbyRequestError);
  });
});
