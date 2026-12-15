import { Effect, Schema } from 'effect';

import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { BoardRawJob } from './board-job.ts';
import { escapedHtmlToMarkdown } from './html-to-markdown.ts';
import { fetchProviderJson, providerRawJob } from './provider-request.ts';

const GREENHOUSE_BOARD_HOSTS = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
]);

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

const GreenhouseJobsResponse = Schema.Struct({
  jobs: Schema.Array(providerRawJob(GreenhouseJob, toBoardRawJob)),
});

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

  const response = yield* fetchProviderJson({
    provider: 'greenhouse',
    boardUrl,
    apiUrl: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`,
    urlParams: { content: 'true' },
    response: GreenhouseJobsResponse,
  });
  return response.jobs;
});
