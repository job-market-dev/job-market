import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Vacancies } from '@job-market/vacancies';

import { cardFactsOf } from '../vacancy-format.ts';

const bareVacancy: Vacancies.ListedVacancy = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Platform Engineer',
  sourceUrl: 'https://careers.example.com/1',
  sourceName: 'Example board',
  company: 'Quokkasoft',
  postedAt: new Date('2026-12-01T10:00:00Z'),
  workplace: null,
  locations: [],
  seniorities: [],
  workHours: [],
  contractTypes: [],
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  hiringParty: 'unknown',
  relocation: null,
  visaSponsorship: null,
  equity: null,
  summary: 'Команда платформы.',
  titleParts: [{ text: 'Platform Engineer', match: false }],
};

describe('cardFactsOf', () => {
  test('С2. Поля модели в карточке', () => {
    const facts = cardFactsOf({
      ...bareVacancy,
      workplace: 'remote',
      seniorities: ['senior'],
      relocation: true,
      visaSponsorship: false,
      hiringParty: 'agency',
    });

    assert.deepEqual(facts, {
      place: 'Удалённо',
      grades: ['Senior'],
      employment: [],
      perks: ['Релокация'],
      agency: true,
    });
    assert.deepEqual(cardFactsOf(bareVacancy), {
      place: undefined,
      grades: [],
      employment: [],
      perks: [],
      agency: false,
    });
  });
});
