import type { SalaryPeriod, Workplace } from '@job-market/database/values';
import { Effect, Schema } from 'effect';

import { BoardFetchError, BoardRawJob, contentHashOf } from './board-job.ts';
import type { Board } from './board-job.ts';
import {
  boardUrlSlug,
  fetchBoardResponse,
  providerRawJob,
} from './board-request.ts';
import { htmlToMarkdown } from './html-to-markdown.ts';

const ASHBY_BOARD_HOSTS = new Set(['jobs.ashbyhq.com']);

const WORKPLACE_OF_ASHBY_TYPE = {
  Remote: 'remote',
  Hybrid: 'hybrid',
  OnSite: 'onsite',
} as const satisfies Record<string, Workplace>;

const SALARY_PERIOD_OF_ASHBY_INTERVAL: Readonly<
  Record<string, SalaryPeriod | undefined>
> = {
  '1 HOUR': 'hour',
  '1 DAY': 'day',
  '1 WEEK': 'week',
  '1 MONTH': 'month',
  '1 YEAR': 'year',
};

const AshbyCompensationComponent = Schema.Struct({
  compensationType: Schema.String,
  interval: Schema.String,
  currencyCode: Schema.NullOr(Schema.String),
  minValue: Schema.NullOr(Schema.Number),
  maxValue: Schema.NullOr(Schema.Number),
});

const AshbyJob = Schema.Struct({
  id: Schema.String,
  jobUrl: Schema.String,
  title: Schema.String,
  location: Schema.String,
  secondaryLocations: Schema.Array(Schema.Struct({ location: Schema.String })),
  descriptionHtml: Schema.String,
  publishedAt: Schema.DateFromString,
  isListed: Schema.Boolean,
  workplaceType: Schema.NullOr(Schema.Literals(['Remote', 'Hybrid', 'OnSite'])),
  shouldDisplayCompensationOnJobPostings: Schema.Boolean,
  compensation: Schema.Struct({
    summaryComponents: Schema.Array(AshbyCompensationComponent),
  }),
});

type AshbySalary = Pick<
  typeof BoardRawJob.Type,
  'salaryMin' | 'salaryMax' | 'salaryCurrency' | 'salaryPeriod'
>;

const NO_SALARY: AshbySalary = {
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
};

function ashbySalaryOf(job: typeof AshbyJob.Type): AshbySalary {
  if (!job.shouldDisplayCompensationOnJobPostings) return NO_SALARY;
  const salaries = job.compensation.summaryComponents.filter(
    (component) => component.compensationType === 'Salary',
  );
  const [salary] = salaries;
  if (salary === undefined || salaries.length > 1) return NO_SALARY;
  const salaryPeriod = SALARY_PERIOD_OF_ASHBY_INTERVAL[salary.interval];
  if (salaryPeriod === undefined) return NO_SALARY;
  return {
    salaryMin: salary.minValue,
    salaryMax: salary.maxValue,
    salaryCurrency: salary.currencyCode,
    salaryPeriod,
  };
}

function toBoardRawJob(
  job: typeof AshbyJob.Type,
  raw: Readonly<Record<string, unknown>>,
): typeof BoardRawJob.Type | null {
  if (!job.isListed) return null;
  const fields = {
    url: job.jobUrl,
    title: job.title,
    locations: [
      job.location,
      ...job.secondaryLocations.map((secondary) => secondary.location),
    ],
    workplace:
      job.workplaceType === null
        ? null
        : WORKPLACE_OF_ASHBY_TYPE[job.workplaceType],
    ...ashbySalaryOf(job),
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

const AshbyRawJob = providerRawJob(
  AshbyJob,
  Schema.NullOr(BoardRawJob),
  toBoardRawJob,
);

const AshbyJobsResponse = Schema.Struct({
  jobs: Schema.Array(AshbyRawJob),
});

export const fetchAshbyJobs = Effect.fn('fetchAshbyJobs')(function* (
  board: Board,
) {
  const slug = boardUrlSlug(board.url, ASHBY_BOARD_HOSTS);
  if (slug === undefined)
    return yield* new BoardFetchError({
      provider: board.provider,
      url: board.url,
      cause: 'board url has no Ashby board slug',
    });

  const response = yield* fetchBoardResponse(
    board,
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
    { includeCompensation: 'true' },
    AshbyJobsResponse,
  );
  return response.jobs.filter((job) => job !== null);
});
