import { ActorOutputError, Apify } from '@job-market/apify';
import { Db } from '@job-market/db';
import { Effect, Result, Schema } from 'effect';

import { ReadError } from '../read-error.ts';
import { ACTOR_WAIT_SECS } from '../reader.ts';
import type { Reader } from '../reader.ts';
import { stripSections } from '../section.ts';
import { linkedinPath } from './linkedin-url.ts';

export const LINKEDIN_POST_ACTOR_ID = 'apimaestro~linkedin-post-detail';

const LINKEDIN_POST_READER = 'linkedin-post';

const ACTIVITY_PATHS = [
  /^\/posts\/[^/]*-activity-(\d+)(?:-[^/]*)?\/?$/u,
  /^\/feed\/update\/urn:li:activity:(\d+)\/?$/u,
];

const SHARE_PATHS = [
  /^\/posts\/[^/]*-share-(\d+)(?:-[^/]*)?\/?$/u,
  /^\/feed\/update\/urn:li:share:(\d+)\/?$/u,
];

const SHARE_PREFIX = 'share:';

const optionalText = Schema.optionalKey(Schema.NullOr(Schema.String));

const PostItemSchema = Schema.Struct({
  post: Schema.Struct({
    id: Schema.NullOr(Schema.String),
    text: optionalText,
    urn: Schema.optionalKey(
      Schema.NullOr(Schema.Struct({ share_urn: optionalText })),
    ),
  }),
  author: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({ name: optionalText, profile_url: optionalText }),
    ),
  ),
});

type PostItem = typeof PostItemSchema.Type;

const ActorFailedPostItem = Schema.Struct({
  message: Schema.String,
  errorDetails: optionalText,
  input: Schema.String,
});

const decodePostItem = Schema.decodeUnknownResult(PostItemSchema);
const decodeActorFailedPostItem =
  Schema.decodeUnknownResult(ActorFailedPostItem);

export function parsePostUrl(url: string): string | null {
  const path = linkedinPath(url);
  if (path === null) return null;
  for (const pattern of ACTIVITY_PATHS) {
    const id = pattern.exec(path)?.[1];
    if (id !== undefined) return id;
  }
  for (const pattern of SHARE_PATHS) {
    const id = pattern.exec(path)?.[1];
    if (id !== undefined) return `${SHARE_PREFIX}${id}`;
  }
  return null;
}

type PostAuthor = {
  readonly name: string | null;
  readonly url: string | null;
};

function postBody(author: PostAuthor, text: string): string | null {
  const content = text.trim();
  if (content === '') return null;
  const name = author.name?.trim() ?? '';
  if (name === '') return content;
  const url = author.url?.trim() ?? '';
  return `${url === '' ? name : `${name} (${url})`}\n${content}`;
}

function actorInput(id: string): string {
  return id.startsWith(SHARE_PREFIX)
    ? `https://www.linkedin.com/feed/update/urn:li:share:${id.slice(SHARE_PREFIX.length)}`
    : id;
}

function requestedId(
  post: PostItem['post'],
  wanted: readonly string[],
): string | null {
  if (post.id !== null && wanted.includes(post.id)) return post.id;
  const shareId = post.urn?.share_urn ?? null;
  if (shareId !== null && wanted.includes(`${SHARE_PREFIX}${shareId}`))
    return `${SHARE_PREFIX}${shareId}`;
  return null;
}

const collectedPostBodies = Effect.fn('collectedPostBodies')(function* (
  ids: readonly string[],
) {
  const db = yield* Db;
  const rows = yield* db.query.publications.findMany({
    columns: { externalId: true, content: true },
    with: { author: { columns: { name: true, url: true } } },
    where: { connector: 'linkedin', externalId: { in: [...ids] } },
  });
  return new Map(
    rows.map((row) => [
      row.externalId,
      postBody(
        { name: row.author?.name ?? null, url: row.author?.url ?? null },
        stripSections(row.content),
      ),
    ]),
  );
});

export const linkedinPostReader = Effect.gen(function* () {
  const apify = yield* Apify;
  const db = yield* Db;
  const fetch = Effect.fn('LinkedinPostReader.fetch')(
    function* (ids: readonly string[]) {
      const collected = yield* collectedPostBodies(ids).pipe(
        Effect.provideService(Db, db),
        Effect.catch((err) =>
          Effect.logWarning(
            'LinkedIn posts lookup failed, reading them with the actor',
            { err },
          ).pipe(Effect.as(new Map<string, string | null>())),
        ),
      );
      const bodies = new Map<string, string>();
      for (const [id, body] of collected)
        if (body !== null) bodies.set(id, body);

      const rest = ids.filter((id) => !collected.has(id));
      if (rest.length === 0) return bodies;

      const run = yield* apify
        .runActor(
          LINKEDIN_POST_ACTOR_ID,
          { post_urls: rest.map((id) => actorInput(id)) },
          { waitSecs: ACTOR_WAIT_SECS },
        )
        .pipe(
          Effect.mapError(
            (cause) => new ReadError({ reader: LINKEDIN_POST_READER, cause }),
          ),
        );
      for (const [index, item] of run.items.entries()) {
        const decoded = decodePostItem(item);
        if (Result.isFailure(decoded)) {
          const failed = decodeActorFailedPostItem(item);
          if (Result.isFailure(failed)) {
            return yield* new ReadError({
              reader: LINKEDIN_POST_READER,
              cause: new ActorOutputError({
                index,
                runId: run.runId,
                cause: decoded.failure,
              }),
            });
          }
          yield* Effect.logWarning('Actor could not read a LinkedIn post', {
            runId: run.runId,
            input: failed.success.input,
            message: failed.success.message,
            errorDetails: failed.success.errorDetails,
          });
          continue;
        }
        const { post, author } = decoded.success;
        const id = requestedId(post, rest);
        if (id === null) continue;
        const body = postBody(
          { name: author?.name ?? null, url: author?.profile_url ?? null },
          post.text ?? '',
        );
        if (body !== null) bodies.set(id, body);
      }
      return bodies;
    },
    Effect.annotateLogs({ module: 'enricher', reader: LINKEDIN_POST_READER }),
  );

  return {
    kind: LINKEDIN_POST_READER,
    label: 'Пост LinkedIn',
    parseUrl: parsePostUrl,
    fetch,
  } satisfies Reader;
});
