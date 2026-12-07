import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Exit, Option } from 'effect';

import type { SourceRead } from '../contract.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import {
  fakeGreenhouseBoards,
  greenhouseJob,
} from './fake-greenhouse.test-utils.ts';
import type { FakeGreenhouseBoards } from './fake-greenhouse.test-utils.ts';
import { GreenhouseBoards } from './greenhouse-boards.ts';
import type { GreenhouseJob } from './greenhouse-boards.ts';
import { GreenhouseRequestError } from './greenhouse-request-error.ts';
import { readBoard } from './read-board.ts';
import type { GreenhouseConfig } from './read-board.ts';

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

function read(
  boards: FakeGreenhouseBoards,
  cursor: BoardCursor | null,
  options: { readonly key?: string; readonly config?: GreenhouseConfig } = {},
): Promise<Exit.Exit<SourceRead<BoardCursor>, GreenhouseRequestError>> {
  return Effect.runPromiseExit(
    readBoard({
      key: options.key ?? 'wrike',
      config: options.config ?? {},
      cursor,
      since: new Date('2026-11-18T12:00:00.000Z'),
    }).pipe(Effect.provideService(GreenhouseBoards, boards)),
  );
}

async function readOk(
  boards: FakeGreenhouseBoards,
  cursor: BoardCursor | null,
  options: { readonly key?: string; readonly config?: GreenhouseConfig } = {},
): Promise<SourceRead<BoardCursor>> {
  const exit = await read(boards, cursor, options);
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

const ids = (result: SourceRead<BoardCursor>): string[] =>
  result.publications.map((publication) => publication.externalId);

describe('readBoard of greenhouse', () => {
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

  test('reads the board from config, and from the source key without it', async () => {
    const boards = fakeGreenhouseBoards(
      new Map([
        ['ahrefsjobs', [greenhouseJob()]],
        ['wrike', [greenhouseJob()]],
      ]),
    );

    const fromConfig = await readOk(boards, null, {
      key: 'ahrefs',
      config: { board: 'ahrefsjobs' },
    });
    await readOk(boards, null);

    assert.deepEqual(boards.boards, ['ahrefsjobs', 'wrike']);
    assert.equal(
      fromConfig.publications[0]?.externalId,
      'ahrefsjobs/4664056005',
    );
  });

  test('fails with the error of the board', async () => {
    const exit = await read(
      fakeGreenhouseBoards(new Map([['wrike', [greenhouseJob()]]]), {
        failOnCall: 1,
      }),
      null,
    );

    assert.ok(Exit.isFailure(exit));
    const error = Option.getOrUndefined(Exit.findErrorOption(exit));
    assert.ok(error instanceof GreenhouseRequestError);
  });
});
