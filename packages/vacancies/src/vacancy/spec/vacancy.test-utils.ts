import { Layer } from 'effect';

import { currencyRatesWithoutApi } from '../../spec/currency-rates.test-utils.ts';
import type { NewVacancy, VacancyFilters } from '../types.ts';
import { Vacancies } from '../vacancies.ts';

export const newVacancy: NewVacancy = {
  source: 'api',
  sourceUrl: 'https://careers.example.com/1',
  sourceName: 'Example board',
  postedAt: new Date('2026-12-01T10:00:00Z'),
  expiresAt: null,
  companyId: null,
  salarySource: null,
  sourceDescription: 'We use Kubernetes every day.',
  fields: {
    title: 'Platform Engineer',
    company: 'Quokkasoft',
    companyUrl: null,
    occupationId: null,
    suggestedOccupation: null,
    hiringParty: 'employer',
    language: 'en',
    seniorities: ['senior'],
    experienceYearsMin: 5,
    workplace: 'hybrid',
    places: [],
    workHours: ['full_time'],
    contractTypes: ['employee'],
    salary: null,
    equity: null,
    languages: [],
    relocation: null,
    visaSponsorship: null,
    apply: { urls: [], emails: [], directMessage: false },
    summary: 'Команда платформы.',
    responsibilities: ['Run the observability stack'],
    requirements: [],
    benefits: ['Paid sabbatical'],
    skills: [{ raw: 'Terraform', required: true }],
  },
};

export const testVacancies = Vacancies.layerWithoutDependencies.pipe(
  Layer.provide(currencyRatesWithoutApi),
);

export const noFilters: VacancyFilters = {
  grade: [],
  workplace: [],
  anywhere: [],
  hours: [],
  contract: [],
  company: [],
  posted: [],
  extra: [],
};
