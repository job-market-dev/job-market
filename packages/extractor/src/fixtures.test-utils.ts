import type { PublicationForModel } from '@job-market/publication-text';

import type { OccupationNode } from './occupations.ts';
import type { ModelVacancy } from './vacancy.ts';

const node = (
  id: string,
  parentId: string | null,
  description: string,
): OccupationNode => ({
  id,
  parentId,
  name: id,
  description,
});

export const TREE: readonly OccupationNode[] = [
  node('frontend', 'engineering', 'Интерфейсы в браузере.'),
  node('root', null, 'Без профессии.'),
  node('engineering', 'it', 'Разработчики без понятного направления.'),
  node('it', 'root', 'Софт и инфраструктура.'),
];

export const publication: PublicationForModel = {
  connector: 'open-telegram',
  content:
    'Senior Frontend (React, TypeScript), 5+ years. Remote from EU or office in Berlin. English B2. Nice to have: Next.js. €70–90k gross',
  postedAt: new Date('2026-11-19T10:00:00.000Z'),
  author: { name: 'forhr', url: 'https://t.me/forhr', headline: null },
};

export function modelVacancy(
  overrides: Partial<ModelVacancy> = {},
): ModelVacancy {
  return {
    title: 'Senior Frontend',
    company: null,
    companyUrl: null,
    hiringParty: 'unknown',
    occupation: 'frontend',
    suggestedOccupation: null,
    seniority: 'senior',
    experienceYearsMin: 5,
    workplace: 'hybrid',
    places: [
      {
        role: 'hiring',
        city: null,
        country: null,
        region: 'ЕС',
        raw: 'Remote from EU',
      },
      {
        role: 'office',
        city: 'Berlin',
        country: null,
        region: null,
        raw: 'office in Berlin',
      },
    ],
    employmentTypes: [],
    salary: {
      min: 70_000,
      max: 90_000,
      currency: 'EUR',
      period: 'year',
      raw: '€70–90k gross',
      gross: true,
    },
    equity: null,
    skills: ['React', 'TypeScript'],
    niceSkills: ['Next.js'],
    languages: [{ code: 'en', level: 'B2' }],
    relocation: null,
    visaSponsorship: null,
    apply: { urls: [], emails: [], directMessage: false },
    summary: 'Фронтенд продукта.',
    responsibilities: [],
    requirements: [],
    benefits: [],
    ...overrides,
  };
}
