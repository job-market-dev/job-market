import type { SalaryPeriod, Workplace } from '@job-market/database/values';
import { Effect, Schema } from 'effect';

import { contentHashOf } from '../../provider-vacancy/functions.ts';
import { NewProviderVacancy } from '../../provider-vacancy/schemas.ts';
import { BoardFetchError } from '../errors.ts';
import { htmlToMarkdown } from './html-to-markdown.ts';
import {
  boardSlug,
  fetchProviderJson,
  providerVacancySchema,
} from './provider-request.ts';

const ASHBY_BOARD_HOSTS = new Set(['jobs.ashbyhq.com']);

const ASHBY_WORKPLACES = {
  OnSite: 'onsite',
  Remote: 'remote',
  Hybrid: 'hybrid',
} as const satisfies Record<string, Workplace>;

const ASHBY_SALARY_PERIODS: ReadonlyMap<string, SalaryPeriod> = new Map([
  ['1 HOUR', 'hour'],
  ['1 DAY', 'day'],
  ['1 WEEK', 'week'],
  ['1 MONTH', 'month'],
  ['1 YEAR', 'year'],
]);

const AshbyCompensationComponent = Schema.Struct({
  compensationType: Schema.String,
  interval: Schema.String,
  currencyCode: Schema.optional(Schema.NullOr(Schema.String)),
  minValue: Schema.optional(Schema.NullOr(Schema.Number)),
  maxValue: Schema.optional(Schema.NullOr(Schema.Number)),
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
  workplaceType: Schema.NullOr(Schema.Literals(['OnSite', 'Remote', 'Hybrid'])),
  shouldDisplayCompensationOnJobPostings: Schema.Boolean,
  compensation: Schema.Struct({
    summaryComponents: Schema.Array(AshbyCompensationComponent),
  }),
});

type AshbySalary = Pick<
  typeof NewProviderVacancy.Type,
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
  const period = ASHBY_SALARY_PERIODS.get(salary.interval);
  if (period === undefined) return NO_SALARY;
  return {
    salaryMin: salary.minValue ?? null,
    salaryMax: salary.maxValue ?? null,
    salaryCurrency: salary.currencyCode ?? null,
    salaryPeriod: period,
  };
}

function toNewProviderVacancy(
  job: typeof AshbyJob.Type,
  raw: Readonly<Record<string, unknown>>,
): typeof NewProviderVacancy.Type | undefined {
  if (!job.isListed) return undefined;
  const fields = {
    url: job.jobUrl,
    title: job.title,
    locations: [
      job.location,
      ...job.secondaryLocations.map((secondary) => secondary.location),
    ],
    workplace:
      job.workplaceType === null ? null : ASHBY_WORKPLACES[job.workplaceType],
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

const AshbyJobsResponse = Schema.Struct({
  jobs: Schema.Array(
    providerVacancySchema(
      AshbyJob,
      Schema.UndefinedOr(NewProviderVacancy),
      toNewProviderVacancy,
    ),
  ),
});

export const fetchAshbyVacancies = Effect.fn('fetchAshbyVacancies')(function* (
  boardUrl: string,
) {
  const slug = boardSlug(boardUrl, ASHBY_BOARD_HOSTS);
  if (slug === undefined)
    return yield* new BoardFetchError({
      provider: 'ashby',
      url: boardUrl,
      cause: 'board url has no Ashby job board name',
    });

  const response = yield* fetchProviderJson(
    'ashby',
    boardUrl,
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
    { includeCompensation: 'true' },
    AshbyJobsResponse,
  );
  return response.jobs.filter((job) => job !== undefined);
});
