import { ActorOutputError, Apify } from '@job-market/apify';
import type {
  ActorRun,
  ActorRunError,
  ApifyRequestError,
} from '@job-market/apify';
import { Context, Effect, Layer } from 'effect';

import { parsePost } from './parse-post.ts';
import type { LinkedinPost } from './parse-post.ts';
import type { LinkedinConfig } from './read-search.ts';

const LINKEDIN_POST_SEARCH_ACTOR_ID = 'harvestapi~linkedin-post-search';

export type LinkedinSearchShape = {
  readonly start: (
    config: LinkedinConfig,
  ) => Effect.Effect<string, ApifyRequestError>;
  readonly collect: (
    runId: string,
    waitSecs: number,
  ) => Effect.Effect<
    'running' | readonly LinkedinPost[],
    ApifyRequestError | ActorRunError | ActorOutputError
  >;
};

function searchInput(
  config: LinkedinConfig,
): Readonly<Record<string, unknown>> {
  return {
    searchQueries: config.queries,
    maxPosts: config.maxPosts,
    ...(config.postedLimit === undefined
      ? {}
      : { postedLimit: config.postedLimit }),
    ...(config.sortBy === undefined ? {} : { sortBy: config.sortBy }),
    profileScraperMode: 'short',
    scrapeReactions: false,
    scrapeComments: false,
  };
}

const parsePosts = Effect.fnUntraced(function* (run: ActorRun) {
  const posts: LinkedinPost[] = [];
  for (const [index, item] of run.items.entries()) {
    const post = yield* parsePost(item).pipe(
      Effect.mapError(
        (cause) => new ActorOutputError({ index, runId: run.runId, cause }),
      ),
    );
    if (post !== null) posts.push(post);
  }
  return posts;
});

export class LinkedinSearch extends Context.Service<
  LinkedinSearch,
  LinkedinSearchShape
>()('@job-market/connectors/LinkedinSearch') {
  static readonly layerWithoutDependencies = Layer.effect(
    this,
    Effect.gen(function* () {
      const apify = yield* Apify;
      return LinkedinSearch.of({
        start: Effect.fn('LinkedinSearch.start')(function* (
          config: LinkedinConfig,
        ) {
          return yield* apify.startActor(
            LINKEDIN_POST_SEARCH_ACTOR_ID,
            searchInput(config),
          );
        }),
        collect: Effect.fn('LinkedinSearch.collect')(function* (
          runId: string,
          waitSecs: number,
        ) {
          const run = yield* apify.collectRun(runId, waitSecs);
          if (run === 'running') return run;
          return yield* parsePosts(run);
        }),
      });
    }),
  );

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Apify.layer),
  );
}
