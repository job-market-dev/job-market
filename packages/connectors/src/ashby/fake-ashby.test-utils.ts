import type { Db } from '@job-market/db';
import type { Extractor } from '@job-market/extractor';
import { Effect, Layer } from 'effect';

import { noMining, storesOnTestDb } from '../connector.test-utils.ts';
import type { PublicationStore } from '../publication-store.ts';
import { AshbyBoards } from './ashby-boards.ts';
import type { AshbyBoardsShape, AshbyJob } from './ashby-boards.ts';
import { AshbyRequestError } from './ashby-request-error.ts';
import { Ashby } from './ashby.ts';

export type FakeAshbyBoards = AshbyBoardsShape & {
  readonly boards: readonly string[];
};

export function fakeAshbyBoards(
  jobs: ReadonlyMap<string, readonly AshbyJob[]>,
  options: { readonly failOnCall?: number } = {},
): FakeAshbyBoards {
  const boards: string[] = [];
  return {
    boards,
    fetchJobs: (board) =>
      Effect.suspend(() => {
        boards.push(board);
        const found = jobs.get(board);
        if (boards.length === options.failOnCall || found === undefined) {
          return Effect.fail(
            new AshbyRequestError({ board, cause: new Error('HTTP 503') }),
          );
        }
        return Effect.succeed(found);
      }),
  };
}

export function ashbyJob(overrides: Partial<AshbyJob> = {}): AshbyJob {
  return {
    id: 'd5bc2302-202f-4596-9c4d-8720d1e79064',
    title: 'Product Marketing Manager, Partnerships',
    jobUrl:
      'https://jobs.ashbyhq.com/Perplexity/d5bc2302-202f-4596-9c4d-8720d1e79064',
    descriptionHtml: '<p>Perplexity is hiring a Product Marketing Manager.</p>',
    publishedAt: '2026-07-30T21:04:56.462+00:00',
    listed: true,
    location: 'San Francisco',
    secondaryLocations: ['New York City'],
    department: 'Marketing & Communications',
    team: 'Marketing & Communications',
    employmentType: 'FullTime',
    workplaceType: 'Hybrid',
    compensation: '$190K – $250K • Offers Equity',
    ...overrides,
  };
}

export function ashbyReading(
  boards: AshbyBoardsShape,
): Layer.Layer<Ashby, never, PublicationStore> {
  return Ashby.layerWithoutDependencies.pipe(
    Layer.provide([Layer.succeed(AshbyBoards, boards), noMining]),
  );
}

export function ashbyOnTestDb(
  boards: AshbyBoardsShape,
  extractor: Layer.Layer<Extractor>,
): Layer.Layer<Ashby | Db> {
  return Ashby.layerWithoutDependencies.pipe(
    Layer.provide([Layer.succeed(AshbyBoards, boards), extractor]),
    Layer.provideMerge(storesOnTestDb),
  );
}
