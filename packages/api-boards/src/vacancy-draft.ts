import { normalizeSalary } from '@job-market/vacancies';
import type {
  LocatedPlaces,
  Salary,
  VacancyDraft,
} from '@job-market/vacancies';

import type { ModelVacancyFields } from './raw-job-extractor.ts';
import type { ClaimedRawJob } from './raw-job.ts';

type SalaryFields = typeof Salary.Type;
type ModelAnswer = typeof ModelVacancyFields.Type;

function providerSalaryOf(rawJob: ClaimedRawJob): SalaryFields | undefined {
  if (rawJob.salaryMin === null && rawJob.salaryMax === null) return undefined;
  return {
    min: rawJob.salaryMin,
    max: rawJob.salaryMax,
    currency: rawJob.salaryCurrency,
    period: rawJob.salaryPeriod,
    raw: null,
    gross: null,
  };
}

function salaryOf(
  rawJob: ClaimedRawJob,
  answer: ModelAnswer,
): Pick<VacancyDraft, 'salarySource'> & {
  readonly salary: SalaryFields | null;
} {
  const providerSalary = providerSalaryOf(rawJob);
  if (providerSalary !== undefined)
    return { salary: providerSalary, salarySource: 'provider' };
  const textSalary =
    answer.salary === null ? undefined : normalizeSalary(answer.salary);
  if (textSalary !== undefined)
    return { salary: textSalary, salarySource: 'text' };
  return { salary: null, salarySource: null };
}

export function vacancyDraftOf(
  rawJob: ClaimedRawJob,
  answer: ModelAnswer,
  places: LocatedPlaces,
): VacancyDraft {
  const { salary, salarySource } = salaryOf(rawJob, answer);
  return {
    source: 'api',
    sourceUrl: rawJob.url,
    sourceName: rawJob.boardName,
    postedAt: rawJob.publishedAt,
    expiresAt: rawJob.expiresAt,
    companyId: rawJob.companyId,
    places,
    salarySource,
    sourceDescription: rawJob.content,
    fields: {
      ...answer,
      title: rawJob.title,
      company: rawJob.companyName,
      workplace: rawJob.workplace ?? answer.workplace,
      salary,
    },
  };
}
