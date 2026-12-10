import { Effect, Schema } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { BoardJob, BoardJobFields } from './board-job.ts';
import { escapedHtmlToMarkdown } from './html-to-markdown.ts';

const GREENHOUSE_BOARD_HOSTS = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
]);

const REQUEST_TIMEOUT = '30 seconds';

function greenhouseBoardToken(boardUrl: string): string | undefined {
  const url = URL.parse(boardUrl);
  if (url === null || !GREENHOUSE_BOARD_HOSTS.has(url.hostname))
    return undefined;
  const segments = url.pathname.split('/').filter((part) => part !== '');
  return segments.length === 1 ? segments[0] : undefined;
}

const GreenhouseJobsResponse = Schema.Struct({
  jobs: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
});

const GreenhouseJob = Schema.Struct({
  id: Schema.Int,
  absolute_url: Schema.String,
  title: Schema.String,
  content: Schema.String,
  first_published: Schema.DateFromString,
  application_deadline: Schema.NullOr(Schema.DateFromString),
  offices: Schema.Array(Schema.Struct({ name: Schema.String })),
});

function toBoardJob(
  job: typeof GreenhouseJob.Type,
  raw: Readonly<Record<string, unknown>>,
): BoardJob {
  const fields: BoardJobFields = {
    externalId: String(job.id),
    url: job.absolute_url,
    title: job.title,
    locations: job.offices.map((office) => office.name),
    content: escapedHtmlToMarkdown(job.content),
    publishedAt: job.first_published,
    expiresAt: job.application_deadline,
    closed: false,
    workplace: null,
    salary: null,
  };
  return { ...fields, raw, contentHash: contentHashOf(fields) };
}

const decodeJobs = Effect.fn('decodeGreenhouseJobs')(function* (body: unknown) {
  const { jobs } = yield* Schema.decodeUnknownEffect(GreenhouseJobsResponse)(
    body,
  );
  return yield* Effect.forEach(jobs, (raw) =>
    Schema.decodeUnknownEffect(GreenhouseJob)(raw).pipe(
      Effect.map((job) => toBoardJob(job, raw)),
    ),
  );
});

export const makeFetchGreenhouseJobs = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.transform((sendRequest) =>
      Effect.provideService(sendRequest, FetchHttpClient.RequestInit, {
        redirect: 'manual',
      }),
    ),
    HttpClient.filterStatusOk,
  );

  return Effect.fn('fetchGreenhouseJobs')(function* (boardUrl: string) {
    const token = greenhouseBoardToken(boardUrl);
    if (token === undefined)
      return yield* new BoardFetchError({
        provider: 'greenhouse',
        url: boardUrl,
        cause: 'board url has no Greenhouse board token',
      });

    return yield* client
      .get(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`,
        { urlParams: { content: 'true' } },
      )
      .pipe(
        Effect.flatMap((response) => response.json),
        Effect.flatMap(decodeJobs),
        Effect.timeout(REQUEST_TIMEOUT),
        Effect.mapError(
          (cause) =>
            new BoardFetchError({
              provider: 'greenhouse',
              url: boardUrl,
              cause,
            }),
        ),
      );
  });
});
