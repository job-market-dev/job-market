import { Effect, Schema, SchemaGetter, SchemaTransformation } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { BoardFetchError, BoardRawJob, contentHashOf } from './board-job.ts';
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

const GreenhouseJob = Schema.Struct({
  id: Schema.Int,
  absolute_url: Schema.String,
  title: Schema.String,
  content: Schema.String,
  first_published: Schema.DateFromString,
  application_deadline: Schema.NullOr(Schema.DateFromString),
  offices: Schema.Array(Schema.Struct({ name: Schema.String })),
});

function toBoardRawJob(
  job: typeof GreenhouseJob.Type,
  raw: Readonly<Record<string, unknown>>,
): typeof BoardRawJob.Type {
  const fields = {
    url: job.absolute_url,
    title: job.title,
    locations: job.offices.map((office) => office.name),
    workplace: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    content: escapedHtmlToMarkdown(job.content),
    publishedAt: job.first_published,
    expiresAt: job.application_deadline,
  };
  return {
    ...fields,
    externalId: String(job.id),
    raw,
    contentHash: contentHashOf(fields),
  };
}

const GreenhouseRawJob = Schema.Record(Schema.String, Schema.Unknown).pipe(
  Schema.decodeTo(
    BoardRawJob,
    new SchemaTransformation.Transformation(
      SchemaGetter.transformEffect((raw, options) =>
        Schema.decodeUnknownEffect(GreenhouseJob)(raw, options).pipe(
          Effect.map((job) => toBoardRawJob(job, raw)),
          Effect.mapError((error) => error.issue),
        ),
      ),
      SchemaGetter.forbidden(() => 'a raw_jobs row is not encoded back'),
    ),
  ),
);

const GreenhouseJobsResponse = Schema.Struct({
  jobs: Schema.Array(GreenhouseRawJob),
});

const requestGreenhouseJobs = Effect.fn('requestGreenhouseJobs')(function* (
  token: string,
) {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.transform((sendRequest) =>
      Effect.provideService(sendRequest, FetchHttpClient.RequestInit, {
        redirect: 'manual',
      }),
    ),
    HttpClient.filterStatusOk,
  );
  const response = yield* client.get(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`,
    { urlParams: { content: 'true' } },
  );
  const body = yield* response.json;
  const { jobs } = yield* Schema.decodeUnknownEffect(GreenhouseJobsResponse)(
    body,
  );
  return jobs;
}, Effect.timeout(REQUEST_TIMEOUT));

export const fetchGreenhouseJobs = Effect.fn('fetchGreenhouseJobs')(function* (
  boardUrl: string,
) {
  const token = greenhouseBoardToken(boardUrl);
  if (token === undefined)
    return yield* new BoardFetchError({
      provider: 'greenhouse',
      url: boardUrl,
      cause: 'board url has no Greenhouse board token',
    });

  return yield* requestGreenhouseJobs(token).pipe(
    Effect.mapError(
      (cause) =>
        new BoardFetchError({ provider: 'greenhouse', url: boardUrl, cause }),
    ),
  );
});
