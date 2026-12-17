import { Vacancies } from '@job-market/vacancies';

import type { ProviderVacancyToParse } from '../provider-vacancy/provider-vacancy.ts';
import type { ModelVacancyFields } from './extractor.ts';

type SalaryFields = typeof Vacancies.Salary.Type;
type ModelAnswer = typeof ModelVacancyFields.Type;

function providerSalaryOf(
  providerVacancy: ProviderVacancyToParse,
): SalaryFields | undefined {
  if (providerVacancy.salaryMin === null && providerVacancy.salaryMax === null)
    return undefined;
  return {
    min: providerVacancy.salaryMin,
    max: providerVacancy.salaryMax,
    currency: providerVacancy.salaryCurrency,
    period: providerVacancy.salaryPeriod,
    raw: null,
    gross: null,
  };
}

function salaryOf(
  providerVacancy: ProviderVacancyToParse,
  answer: ModelAnswer,
): Pick<Vacancies.NewVacancy, 'salarySource'> & {
  readonly salary: SalaryFields | null;
} {
  const providerSalary = providerSalaryOf(providerVacancy);
  if (providerSalary !== undefined)
    return { salary: providerSalary, salarySource: 'provider' };
  const textSalary =
    answer.salary === null
      ? undefined
      : Vacancies.normalizeSalary(answer.salary);
  if (textSalary !== undefined)
    return { salary: textSalary, salarySource: 'text' };
  return { salary: null, salarySource: null };
}

export function newVacancyOf(
  providerVacancy: ProviderVacancyToParse,
  answer: ModelAnswer,
  places: Vacancies.LocatedPlaces,
): Vacancies.NewVacancy {
  const { salary, salarySource } = salaryOf(providerVacancy, answer);
  return {
    source: 'api',
    sourceUrl: providerVacancy.url,
    sourceName: providerVacancy.boardName,
    postedAt: providerVacancy.publishedAt,
    expiresAt: providerVacancy.expiresAt,
    companyId: providerVacancy.companyId,
    places,
    salarySource,
    sourceDescription: providerVacancy.content,
    fields: {
      ...answer,
      title: providerVacancy.title,
      company: providerVacancy.companyName,
      workplace: providerVacancy.workplace ?? answer.workplace,
      salary,
    },
  };
}
