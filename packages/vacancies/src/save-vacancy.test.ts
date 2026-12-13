import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, vacancies } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { runInRolledBackTransaction } from './db.test-utils.ts';
import { saveVacancy } from './save-vacancy.ts';
import type { VacancyDraft } from './save-vacancy.ts';

const draft: VacancyDraft = {
  source: 'api',
  sourceUrl: 'https://careers.example.com/1',
  sourceName: 'Example board',
  postedAt: new Date('2026-12-01T10:00:00Z'),
  expiresAt: null,
  companyId: null,
  locations: ['Berlin, Germany'],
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
  },
};

const matchesWeighted = Effect.fn('matchesWeighted')(function* (
  vacancyId: string,
  query: string,
) {
  const db = yield* Db;
  const [row] = yield* db
    .select({
      matches: sql<boolean>`${vacancies.searchVector} @@ to_tsquery('english', ${query})`,
    })
    .from(vacancies)
    .where(eq(vacancies.id, vacancyId));
  return row?.matches;
});

describe('saveVacancy', () => {
  test('weights the title A, the company B, the extracted sections C and the source description D', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyId = yield* saveVacancy(draft);

        const matches = yield* Effect.forEach(
          [
            'platform:A',
            'quokkasoft:B',
            'quokkasoft:A',
            'observability:C',
            'sabbatical:C',
            'kubernetes:D',
            'kubernetes:C',
          ],
          (query) => matchesWeighted(vacancyId, query),
          { concurrency: 1 },
        );

        assert.deepEqual(matches, [true, true, false, true, true, true, false]);
      }),
    );
  });
});
