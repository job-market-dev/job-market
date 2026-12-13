import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import {
  Db,
  boards,
  companies,
  rawJobs,
  vacancies,
} from '@job-market/database';
import { saveVacancy } from '@job-market/vacancies';
import type { LocatedPlaces } from '@job-market/vacancies';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import type { ModelVacancyFields } from './raw-job-extractor.ts';
import { linkRawJob } from './raw-job.ts';
import type { ClaimedRawJob } from './raw-job.ts';
import { vacancyDraftOf } from './vacancy-draft.ts';

export function claimedRawJob(
  overrides: Partial<ClaimedRawJob> = {},
): ClaimedRawJob {
  return {
    id: '00000000-0000-4000-8000-000000000001',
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
        region: null,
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
    ...overrides,
  };
}

export const noPlaces: LocatedPlaces = {
  locations: [],
  isRemoteFromAnywhere: false,
  raws: [],
};

type TestBoardSchedule = {
  readonly enabled?: boolean;
  readonly nextRunAt?: Date;
  readonly intervalMinutes?: number;
};

export const createBoardWithJobs = Effect.fn('createBoardWithJobs')(function* (
  titles: readonly string[],
  { enabled = true, nextRunAt, intervalMinutes }: TestBoardSchedule = {},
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
    })
    .returning({ id: boards.id });
  assert.ok(board !== undefined);
  if (titles.length > 0)
    yield* db.insert(rawJobs).values(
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
});

export const extractLinkedByParallelRun = Effect.fn(
  'extractLinkedByParallelRun',
)(function* () {
  const db = yield* Db;
  return (rawJob: ClaimedRawJob) =>
    Effect.gen(function* () {
      const vacancyId = yield* saveVacancy(
        vacancyDraftOf(rawJob, modelAnswer(), noPlaces),
      );
      yield* linkRawJob(rawJob.id, vacancyId);
      return modelAnswer();
    }).pipe(Effect.provideService(Db, db), Effect.orDie);
});

export const rawJobsOf = Effect.fn('rawJobsOf')(function* (boardId: string) {
  const db = yield* Db;
  return yield* db
    .select()
    .from(rawJobs)
    .where(eq(rawJobs.boardId, boardId))
    .orderBy(rawJobs.externalId);
});

export const updateRawJob = Effect.fn('updateRawJob')(function* (
  rawJobId: string,
  fields: Partial<typeof rawJobs.$inferInsert>,
) {
  const db = yield* Db;
  yield* db.update(rawJobs).set(fields).where(eq(rawJobs.id, rawJobId));
});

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
