import type { Db } from '@job-market/db';
import type { Extractor } from '@job-market/extractor';
import { Effect, Layer } from 'effect';

import { noMining, storesOnTestDb } from '../connector.test-utils.ts';
import type { PublicationStore } from '../publication-store.ts';
import { GreenhouseBoards } from './greenhouse-boards.ts';
import type {
  GreenhouseBoardsShape,
  GreenhouseJob,
} from './greenhouse-boards.ts';
import { GreenhouseRequestError } from './greenhouse-request-error.ts';
import { Greenhouse } from './greenhouse.ts';

export type FakeGreenhouseBoards = GreenhouseBoardsShape & {
  readonly boards: readonly string[];
};

export function fakeGreenhouseBoards(
  jobs: ReadonlyMap<string, readonly GreenhouseJob[]>,
  options: { readonly failOnCall?: number } = {},
): FakeGreenhouseBoards {
  const boards: string[] = [];
  return {
    boards,
    fetchJobs: (board) =>
      Effect.suspend(() => {
        boards.push(board);
        const found = jobs.get(board);
        if (boards.length === options.failOnCall || found === undefined) {
          return Effect.fail(
            new GreenhouseRequestError({ board, cause: new Error('HTTP 503') }),
          );
        }
        return Effect.succeed(found);
      }),
  };
}

export function greenhouseJob(
  overrides: Partial<GreenhouseJob> = {},
): GreenhouseJob {
  return {
    id: 4_664_056_005,
    title: 'Account Development Manager',
    absoluteUrl: 'https://job-boards.greenhouse.io/wrike/jobs/4664056005',
    content:
      '&lt;p&gt;Wrike is hiring an Account Development Manager in Prague.&lt;/p&gt;',
    updatedAt: '2026-11-04T07:16:11-05:00',
    firstPublished: '2026-02-19T05:41:46-05:00',
    companyName: 'Wrike',
    location: 'Prague',
    departments: ['3210 Expand EMEA'],
    offices: ['Czech Republic'],
    requisitionId: '222',
    language: 'en',
    ...overrides,
  };
}

export function greenhouseReading(
  boards: GreenhouseBoardsShape,
): Layer.Layer<Greenhouse, never, PublicationStore> {
  return Greenhouse.layerWithoutDependencies.pipe(
    Layer.provide([Layer.succeed(GreenhouseBoards, boards), noMining]),
  );
}

export function greenhouseOnTestDb(
  boards: GreenhouseBoardsShape,
  extractor: Layer.Layer<Extractor>,
): Layer.Layer<Greenhouse | Db> {
  return Greenhouse.layerWithoutDependencies.pipe(
    Layer.provide([Layer.succeed(GreenhouseBoards, boards), extractor]),
    Layer.provideMerge(storesOnTestDb),
  );
}
