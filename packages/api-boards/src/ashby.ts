import type { SalaryPeriod, Workplace } from '@job-market/database/values';
import { Effect, Schema } from 'effect';

import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { BoardRawJob } from './board-job.ts';
import { htmlToMarkdown } from './html-to-markdown.ts';
import { fetchProviderJson, providerRawJob } from './provider-request.ts';

const ASHBY_BOARD_HOST = 'jobs.ashbyhq.com';

const ASHBY_WORKPLACES: Readonly<Record<string, Workplace>> = {
  OnSite: 'onsite',
  Hybrid: 'hybrid',
  Remote: 'remote',
};

const ASHBY_SALARY_PERIODS: Readonly<Record<string, SalaryPeriod>> = {
  '1 HOUR': 'hour',
  '1 DAY': 'day',
  '1 WEEK': 'week',
  '1 MONTH': 'month',
  '1 YEAR': 'year',
};

function ashbyBoardSlug(boardUrl: string): string | undefined {
  const url = URL.parse(boardUrl);
  if (url === null || url.hostname !== ASHBY_BOARD_HOST) return undefined;
  const segments = url.pathname.split('/').filter((part) => part !== '');
  return segments.length === 1 ? segments[0] : undefined;
}

const AshbyCompensationComponent = Schema.Struct({
  compensationType: Schema.String,
  interval: Schema.String,
  currencyCode: Schema.NullOr(Schema.String),
  minValue: Schema.NullOr(Schema.Number),
  maxValue: Schema.NullOr(Schema.Number),
});

const AshbyJob = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  jobUrl: Schema.String,
  location: Schema.String,
  secondaryLocations: Schema.Array(Schema.Struct({ location: Schema.String })),
  descriptionHtml: Schema.String,
  publishedAt: Schema.DateFromString,
  workplaceType: Schema.optional(Schema.NullOr(Schema.String)),
  shouldDisplayCompensationOnJobPostings: Schema.Boolean,
  compensation: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        summaryComponents: Schema.Array(AshbyCompensationComponent),
      }),
    ),
  ),
});

type AshbyJobFields = typeof AshbyJob.Type;

const NO_SALARY = {
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
} as const;

function salaryOf(
  job: AshbyJobFields,
): Pick<
  typeof BoardRawJob.Type,
  'salaryMin' | 'salaryMax' | 'salaryCurrency' | 'salaryPeriod'
> {
  if (!job.shouldDisplayCompensationOnJobPostings) return NO_SALARY;
  const salaries = (job.compensation?.summaryComponents ?? []).filter(
    (component) => component.compensationType === 'Salary',
  );
  const [salary] = salaries;
  if (salary === undefined || salaries.length > 1) return NO_SALARY;
  const period = ASHBY_SALARY_PERIODS[salary.interval];
  if (period === undefined) return NO_SALARY;
  return {
    salaryMin: salary.minValue,
    salaryMax: salary.maxValue,
    salaryCurrency: salary.currencyCode,
    salaryPeriod: period,
  };
}

function toBoardRawJob(
  job: AshbyJobFields,
  raw: Readonly<Record<string, unknown>>,
): typeof BoardRawJob.Type {
  const fields = {
    url: job.jobUrl,
    title: job.title,
    locations: [
      job.location,
      ...job.secondaryLocations.map((secondary) => secondary.location),
    ],
    workplace: ASHBY_WORKPLACES[job.workplaceType ?? ''] ?? null,
    ...salaryOf(job),
    content: htmlToMarkdown(job.descriptionHtml),
    publishedAt: job.publishedAt,
    expiresAt: null,
  };
  return {
    ...fields,
    externalId: job.id,
    raw,
    contentHash: contentHashOf(fields),
  };
}

const UnlistedAshbyJob = Schema.Struct({ isListed: Schema.Literal(false) });

const AshbyJobsResponse = Schema.Struct({
  jobs: Schema.Array(
    Schema.Union([UnlistedAshbyJob, providerRawJob(AshbyJob, toBoardRawJob)]),
  ),
});

export const fetchAshbyJobs = Effect.fn('fetchAshbyJobs')(function* (
  boardUrl: string,
) {
  const slug = ashbyBoardSlug(boardUrl);
  if (slug === undefined)
    return yield* new BoardFetchError({
      provider: 'ashby',
      url: boardUrl,
      cause: 'board url has no Ashby job board slug',
    });

  const response = yield* fetchProviderJson({
    provider: 'ashby',
    boardUrl,
    apiUrl: `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
    urlParams: { includeCompensation: 'true' },
    response: AshbyJobsResponse,
  });
  return response.jobs.filter(
    (job): job is typeof BoardRawJob.Type => !('isListed' in job),
  );
});
