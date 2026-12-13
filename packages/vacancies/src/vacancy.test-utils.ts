import { Db, vacancies } from '@job-market/database';
import { inArray } from 'drizzle-orm';
import { Effect } from 'effect';

import { saveVacancy } from './save-vacancy.ts';
import type { VacancyDraft } from './save-vacancy.ts';

export function runOnTestDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

const savedVacancyIds: string[] = [];

export const saveTestVacancy = Effect.fn('saveTestVacancy')(function* (
  draft: VacancyDraft,
) {
  const vacancyId = yield* saveVacancy(draft);
  savedVacancyIds.push(vacancyId);
  return vacancyId;
});

export function deleteSavedVacancies(): Promise<void> {
  return runOnTestDb(
    Effect.gen(function* () {
      if (savedVacancyIds.length === 0) return;
      const db = yield* Db;
      yield* db.delete(vacancies).where(inArray(vacancies.id, savedVacancyIds));
    }),
  );
}

export const vacancyDraft: VacancyDraft = {
  source: 'api',
  sourceUrl: 'https://careers.example.com/1',
  sourceName: 'Example board',
  postedAt: new Date('2026-12-01T10:00:00Z'),
  expiresAt: null,
  companyId: null,
  places: { locations: [], isRemoteFromAnywhere: false, raws: [] },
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
  },
};
