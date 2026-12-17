import { Effect, Schema } from 'effect';

import { contentHashOf } from '../../provider-vacancy/functions.ts';
import { NewProviderVacancy } from '../../provider-vacancy/schemas.ts';
import { BoardFetchError } from '../errors.ts';
import { escapedHtmlToMarkdown } from './html-to-markdown.ts';
import {
  boardSlug,
  fetchProviderJson,
  providerVacancySchema,
} from './provider-request.ts';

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

function toNewProviderVacancy(
  job: typeof GreenhouseJob.Type,
  raw: Readonly<Record<string, unknown>>,
): typeof NewProviderVacancy.Type {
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
  jobs: Schema.Array(
    providerVacancySchema(
      GreenhouseJob,
      NewProviderVacancy,
      toNewProviderVacancy,
    ),
  ),
});

export const fetchGreenhouseVacancies = Effect.fn('fetchGreenhouseVacancies')(
  function* (boardUrl: string) {
    const token = boardSlug(boardUrl, GREENHOUSE_BOARD_HOSTS);
    if (token === undefined)
      return yield* new BoardFetchError({
        provider: 'greenhouse',
        url: boardUrl,
        cause: 'board url has no Greenhouse board token',
      });

    const response = yield* fetchProviderJson(
      'greenhouse',
      boardUrl,
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`,
      { content: 'true' },
      GreenhouseJobsResponse,
    );
    return response.jobs;
  },
);
