import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { Db, vacancies } from '@job-market/database';
import { inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { saveVacancy } from './save-vacancy.ts';
import type { VacancyDraft } from './save-vacancy.ts';

function runOnTestDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

const savedVacancyIds: string[] = [];

after(() =>
  runOnTestDb(
    Effect.gen(function* () {
      if (savedVacancyIds.length === 0) return;
      const db = yield* Db;
      yield* db.delete(vacancies).where(inArray(vacancies.id, savedVacancyIds));
    }),
  ),
);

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

function matchesWeighted(vacancyId: string, query: string) {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const [row] = yield* db
        .select({
          matches: sql<boolean>`${vacancies.searchVector} @@ to_tsquery('english', ${query})`,
        })
        .from(vacancies)
        .where(inArray(vacancies.id, [vacancyId]));
      return row?.matches;
    }),
  );
}

describe('saveVacancy', () => {
  test('weights the title A, the company B, the extracted sections C and the source description D', async () => {
    const vacancyId = await runOnTestDb(saveVacancy(draft));
    savedVacancyIds.push(vacancyId);

    const matches = await Promise.all(
      [
        'platform:A',
        'quokkasoft:B',
        'quokkasoft:A',
        'observability:C',
        'sabbatical:C',
        'kubernetes:D',
        'kubernetes:C',
      ].map((query) => matchesWeighted(vacancyId, query)),
    );

    assert.deepEqual(matches, [true, true, false, true, true, true, false]);
  });
});
