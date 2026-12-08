import { ApifyRequestError } from '@job-market/apify';
import { Clock, Effect, Result, Schema } from 'effect';

import type {
  ParsedAuthor,
  ParsedPublication,
  SourceRead,
} from '../contract.ts';
import { readSince } from '../drain-steps.ts';
import { LinkedinSearch } from './linkedin-search.ts';
import type { LinkedinPost, LinkedinPostAuthor } from './parse-post.ts';

const MAX_POSTS = 100;

const MAX_WAIT_SECS = 60;

export const linkedinConfigSchema = Schema.Struct({
  queries: Schema.Array(Schema.Trim.check(Schema.isMinLength(1))).check(
    Schema.isMinLength(1),
  ),
  maxPosts: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: MAX_POSTS }),
  ),
  postedLimit: Schema.optionalKey(
    Schema.Literals(['1h', '24h', 'week', 'month']),
  ),
  sortBy: Schema.optionalKey(Schema.Literals(['relevance', 'date'])),
});

export const linkedinCursorSchema = Schema.Struct({
  runId: Schema.String.check(Schema.isMinLength(1)),
});

export type LinkedinConfig = typeof linkedinConfigSchema.Type;

export type LinkedinCursor = typeof linkedinCursorSchema.Type;

function authorId(author: LinkedinPostAuthor): string {
  if (author.publicIdentifier !== null) return `in/${author.publicIdentifier}`;
  const url = URL.parse(author.url);
  const path = url?.pathname.replaceAll(/^\/+|\/+$/gu, '') ?? '';
  return path === '' ? author.url : path;
}

function toAuthor(author: LinkedinPostAuthor): ParsedAuthor {
  return {
    externalId: authorId(author),
    name: author.name,
    url: author.url,
    headline: author.headline,
  };
}

function toPublication(post: LinkedinPost): ParsedPublication {
  return {
    externalId: post.id,
    url: post.url,
    content: post.content,
    publishedAt: post.postedAt,
    author: toAuthor(post.author),
  };
}

export const makeSearchReader = Effect.gen(function* () {
  const search = yield* LinkedinSearch;
  return Effect.fn('Linkedin.readSearch')(function* (
    config: LinkedinConfig,
    cursor: LinkedinCursor | null,
    deadline: number,
  ): Effect.fn.Return<SourceRead, ApifyRequestError> {
    const since = (yield* readSince).getTime();
    if ((yield* Clock.currentTimeMillis) >= deadline) {
      return { publications: [], cursor, more: true };
    }

    const runId = cursor?.runId ?? (yield* search.start(config));
    const now = yield* Clock.currentTimeMillis;
    const waitSecs = Math.min(
      MAX_WAIT_SECS,
      Math.max(0, Math.floor((deadline - now) / 1000)),
    );
    const collected = yield* search
      .collect(runId, waitSecs)
      .pipe(Effect.result);
    if (Result.isFailure(collected)) {
      const { failure } = collected;
      if (failure instanceof ApifyRequestError) return yield* failure;
      return {
        publications: [],
        cursor: null,
        more: false,
        error: failure,
      };
    }
    const posts = collected.success;
    if (posts === 'running')
      return { publications: [], cursor: { runId }, more: true };

    return {
      publications: posts
        .filter((post) => post.postedAt.getTime() >= since)
        .map((post) => toPublication(post)),
      cursor: null,
      more: false,
    };
  });
});
