import { Effect, Schema } from 'effect';

import { BoardFetchError, BoardRawJob, contentHashOf } from './board-job.ts';
import type { Board } from './board-job.ts';
import {
  boardUrlSlug,
  fetchBoardResponse,
  providerRawJob,
} from './board-request.ts';
import { escapedHtmlToMarkdown } from './html-to-markdown.ts';

const GREENHOUSE_BOARD_HOSTS = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
]);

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

const GreenhouseRawJob = providerRawJob(
  GreenhouseJob,
  BoardRawJob,
  toBoardRawJob,
);

const GreenhouseJobsResponse = Schema.Struct({
  jobs: Schema.Array(GreenhouseRawJob),
});

export const fetchGreenhouseJobs = Effect.fn('fetchGreenhouseJobs')(function* (
  board: Board,
) {
  const token = boardUrlSlug(board.url, GREENHOUSE_BOARD_HOSTS);
  if (token === undefined)
    return yield* new BoardFetchError({
      provider: board.provider,
      url: board.url,
      cause: 'board url has no Greenhouse board token',
    });

  const response = yield* fetchBoardResponse(
    board,
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`,
    { content: 'true' },
    GreenhouseJobsResponse,
  );
  return response.jobs;
});
