import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import {
  Db,
  boards,
  companies,
  providerVacancies,
  vacancies,
  vacancyLocations,
  vacancySkills,
} from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import { and, eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { newVacancyOf } from '../parser/internal/new-vacancy.ts';
import type { ModelVacancyFields } from '../parser/internal/prompt.ts';
import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import type { ProviderVacancyToParse } from '../provider-vacancy/types.ts';

export function providerVacancyToParse(
  overrides: Partial<ProviderVacancyToParse> = {},
): ProviderVacancyToParse {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    status: 'pending',
    vacancyId: null,
    contentHash: 'hash-0',
    url: 'https://careers.example.com/1',
    title: 'Senior Software Engineer, Payments',
    locations: ['San Francisco, CA', 'Remote - US'],
    workplace: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    content: 'We pay $180,000 – $220,000 per year.',
    publishedAt: new Date('2026-12-01T10:00:00Z'),
    expiresAt: new Date('2027-01-31T00:00:00Z'),
    closedAt: null,
    boardName: 'Airbnb',
    companyId: '00000000-0000-4000-8000-0000000000c0',
    companyName: 'Airbnb',
    ...overrides,
  };
}

export function modelAnswer(
  overrides: Partial<typeof ModelVacancyFields.Type> = {},
): typeof ModelVacancyFields.Type {
  return {
    companyUrl: null,
    occupationId: null,
    suggestedOccupation: null,
    hiringParty: 'employer',
    language: 'en',
    seniorities: ['senior'],
    experienceYearsMin: 5,
    workplace: 'remote',
    places: [
      {
        raw: 'Berlin, Germany',
        country: 'Germany',
        city: 'Berlin',
        region: '',
        remote: false,
      },
    ],
    workHours: ['full_time'],
    contractTypes: ['employee'],
    salary: {
      min: 180_000,
      max: 220_000,
      currency: 'usd',
      period: 'year',
      raw: '$180,000 – $220,000',
      gross: true,
    },
    equity: true,
    languages: [],
    relocation: null,
    visaSponsorship: null,
    apply: { urls: [], emails: [], directMessage: false },
    summary: 'Платёжная команда.',
    responsibilities: ['Build payment flows'],
    requirements: ['5+ years of backend experience'],
    benefits: ['Stock options'],
    skills: [],
    ...overrides,
  };
}

type TestBoardSchedule = {
  readonly enabled?: boolean;
  readonly nextRunAt?: Date;
  readonly intervalMinutes?: number;
  readonly consecutiveFailures?: number;
  readonly lastError?: string;
};

export const createBoardWithVacancies = Effect.fn('createBoardWithVacancies')(
  function* (
    titles: readonly string[],
    {
      enabled = true,
      nextRunAt,
      intervalMinutes,
      consecutiveFailures,
      lastError,
    }: TestBoardSchedule = {},
  ) {
    const db = yield* Db;
    const url = `https://boards.greenhouse.io/test-${randomUUID()}`;
    const [company] = yield* db
      .insert(companies)
      .values({ name: 'Parse test company' })
      .returning({ id: companies.id });
    assert.ok(company !== undefined);
    const [board] = yield* db
      .insert(boards)
      .values({
        provider: 'greenhouse',
        url,
        name: 'Parse test board',
        companyId: company.id,
        enabled,
        nextRunAt,
        intervalMinutes,
        consecutiveFailures,
        lastError,
      })
      .returning({ id: boards.id });
    assert.ok(board !== undefined);
    if (titles.length > 0)
      yield* db.insert(providerVacancies).values(
        titles.map((title, index) => ({
          boardId: board.id,
          externalId: String(index),
          url: `https://careers.example.com/${board.id}/${index}`,
          title,
          locations: ['Berlin, Germany'],
          content: `About ${title}`,
          publishedAt: new Date('2026-12-01T10:00:00Z'),
          raw: {},
          contentHash: `hash-${index}`,
        })),
      );
    return { boardId: board.id, companyId: company.id, url };
  },
);

export const extractLinkedByParallelRun = Effect.fn(
  'extractLinkedByParallelRun',
)(function* () {
  const vacancyService = yield* Vacancies.Vacancies;
  const providerVacancyService = yield* ProviderVacancies;
  return (providerVacancy: ProviderVacancyToParse) =>
    Effect.gen(function* () {
      const vacancyId = yield* vacancyService.save(
        newVacancyOf(providerVacancy, modelAnswer()),
        providerVacancy.vacancyId,
      );
      yield* providerVacancyService.link(providerVacancy.id, vacancyId);
      return modelAnswer();
    }).pipe(Effect.orDie);
});

export const providerVacanciesOf = Effect.fn('providerVacanciesOf')(function* (
  boardId: string,
) {
  const db = yield* Db;
  return yield* db
    .select()
    .from(providerVacancies)
    .where(eq(providerVacancies.boardId, boardId))
    .orderBy(providerVacancies.externalId);
});

export const updateProviderVacancy = Effect.fn('updateProviderVacancy')(
  function* (
    providerVacancyId: string,
    fields: Partial<typeof providerVacancies.$inferInsert>,
  ) {
    const db = yield* Db;
    yield* db
      .update(providerVacancies)
      .set(fields)
      .where(eq(providerVacancies.id, providerVacancyId));
  },
);

export const nextRunAtOf = Effect.fn('nextRunAtOf')(function* (
  boardId: string,
) {
  const db = yield* Db;
  const [board] = yield* db
    .select({ nextRunAt: boards.nextRunAt })
    .from(boards)
    .where(eq(boards.id, boardId));
  assert.ok(board !== undefined);
  return board.nextRunAt;
});

export const vacanciesOfCompany = Effect.fn('vacanciesOfCompany')(function* (
  companyId: string,
) {
  const db = yield* Db;
  return yield* db
    .select({
      id: vacancies.id,
      source: vacancies.source,
      sourceUrl: vacancies.sourceUrl,
      sourceName: vacancies.sourceName,
      summary: vacancies.summary,
      postedAt: vacancies.postedAt,
      title: vacancies.title,
      company: vacancies.company,
      occupationId: vacancies.occupationId,
      experienceYearsMin: vacancies.experienceYearsMin,
      salarySource: vacancies.salarySource,
      locations: vacancies.locations,
      isRemoteFromAnywhere: vacancies.isRemoteFromAnywhere,
      duplicateOfId: vacancies.duplicateOfId,
    })
    .from(vacancies)
    .where(eq(vacancies.companyId, companyId));
});

export const vacancyLocationRawsOf = Effect.fn('vacancyLocationRawsOf')(
  function* (vacancyId: string) {
    const db = yield* Db;
    const rows = yield* db
      .select({ raw: vacancyLocations.raw })
      .from(vacancyLocations)
      .where(eq(vacancyLocations.vacancyId, vacancyId))
      .orderBy(vacancyLocations.position);
    return rows.map((row) => row.raw);
  },
);

export const vacancySkillsOf = Effect.fn('vacancySkillsOf')(function* (
  vacancyId: string,
) {
  const db = yield* Db;
  return yield* db
    .select({
      position: vacancySkills.position,
      raw: vacancySkills.raw,
      required: vacancySkills.required,
      skillId: vacancySkills.skillId,
    })
    .from(vacancySkills)
    .where(eq(vacancySkills.vacancyId, vacancyId))
    .orderBy(vacancySkills.position);
});

export const vacancyMatchesSearch = Effect.fn('vacancyMatchesSearch')(
  function* (vacancyId: string, word: string) {
    const db = yield* Db;
    const found = yield* db
      .select({ id: vacancies.id })
      .from(vacancies)
      .where(
        and(
          eq(vacancies.id, vacancyId),
          sql`${vacancies.searchVector} @@ plainto_tsquery('english', ${word})`,
        ),
      );
    return found.length === 1;
  },
);

export const vacancyClosingOf = Effect.fn('vacancyClosingOf')(function* (
  vacancyId: string,
) {
  const db = yield* Db;
  const [vacancy] = yield* db
    .select({
      closedAt: vacancies.closedAt,
      closedReason: vacancies.closedReason,
    })
    .from(vacancies)
    .where(eq(vacancies.id, vacancyId));
  assert.ok(vacancy !== undefined);
  return vacancy;
});

export const updateVacancy = Effect.fn('updateVacancy')(function* (
  vacancyId: string,
  fields: Partial<typeof vacancies.$inferInsert>,
) {
  const db = yield* Db;
  yield* db.update(vacancies).set(fields).where(eq(vacancies.id, vacancyId));
});

export const clearSearchVector = Effect.fn('clearSearchVector')(function* (
  vacancyId: string,
) {
  const db = yield* Db;
  yield* db
    .update(vacancies)
    .set({ searchVector: sql`to_tsvector('simple'::regconfig, '')` })
    .where(eq(vacancies.id, vacancyId));
});

export const vacancyUpdatedAtOf = Effect.fn('vacancyUpdatedAtOf')(function* (
  vacancyId: string,
) {
  const db = yield* Db;
  const [vacancy] = yield* db
    .select({ updatedAt: vacancies.updatedAt })
    .from(vacancies)
    .where(eq(vacancies.id, vacancyId));
  assert.ok(vacancy !== undefined);
  return vacancy.updatedAt;
});

export const searchVectorTextOf = Effect.fn('searchVectorTextOf')(function* (
  vacancyId: string,
) {
  const db = yield* Db;
  const [vacancy] = yield* db
    .select({ text: sql<string>`${vacancies.searchVector}::text` })
    .from(vacancies)
    .where(eq(vacancies.id, vacancyId));
  assert.ok(vacancy !== undefined);
  return vacancy.text;
});
