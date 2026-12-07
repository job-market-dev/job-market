import type { Classifier } from '@job-market/classifier';
import type { Db } from '@job-market/db';
import type { Enricher, Enrichment } from '@job-market/enricher';
import type { Extractor } from '@job-market/extractor';
import { Effect, Layer } from 'effect';

import { fakeEnricher, testDbLayer } from '../fixtures.test-utils.ts';
import { LinkedinSearch } from './linkedin-search.ts';
import type { LinkedinSearchShape } from './linkedin-search.ts';
import type { LinkedinPost } from './parse-post.ts';
import type { LinkedinConfig } from './read-search.ts';

type Collect = ReturnType<LinkedinSearchShape['collect']>;

export type Collected = Effect.Success<Collect>;

type CollectError = Effect.Error<Collect>;

type StartError = Effect.Error<ReturnType<LinkedinSearchShape['start']>>;

export type FakeLinkedinSearch = LinkedinSearchShape & {
  readonly started: LinkedinConfig[];
  readonly collected: { readonly runId: string; readonly waitSecs: number }[];
};

export function fakeLinkedinSearch(
  collected: Collected,
  options: {
    readonly startFails?: StartError | undefined;
    readonly collectFails?: CollectError | undefined;
  } = {},
): FakeLinkedinSearch {
  const started: LinkedinConfig[] = [];
  const collectedRuns: { runId: string; waitSecs: number }[] = [];
  return {
    started,
    collected: collectedRuns,
    start: (search) =>
      Effect.suspend(() => {
        started.push(search);
        return options.startFails === undefined
          ? Effect.succeed('run-1')
          : Effect.fail(options.startFails);
      }),
    collect: (runId, waitSecs) =>
      Effect.suspend(() => {
        collectedRuns.push({ runId, waitSecs });
        return options.collectFails === undefined
          ? Effect.succeed(collected)
          : Effect.fail(options.collectFails);
      }),
  };
}

export function linkedinPost(
  id: number,
  now: Date,
  overrides: Partial<LinkedinPost> = {},
): LinkedinPost {
  return {
    id: String(7_330_988_768_578_920_000 + id),
    url: `https://www.linkedin.com/posts/jane-doe_hiring-activity-${String(id)}`,
    content: `Hiring #${String(id)}`,
    postedAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
    author: {
      name: 'Jane Doe',
      url: 'https://www.linkedin.com/in/jane-doe',
      headline: 'Hiring at Acme',
      publicIdentifier: 'jane-doe',
    },
    ...overrides,
  };
}

export function linkedinOnTestDb(
  search: LinkedinSearchShape,
  models: {
    readonly classifier: Layer.Layer<Classifier>;
    readonly extractor: Layer.Layer<Extractor>;
    readonly enrich?: (text: string) => Enrichment;
  },
): Layer.Layer<LinkedinSearch | Classifier | Extractor | Enricher | Db> {
  return Layer.mergeAll(
    Layer.succeed(LinkedinSearch, search),
    models.classifier,
    models.extractor,
    fakeEnricher(models.enrich),
    testDbLayer,
  );
}
