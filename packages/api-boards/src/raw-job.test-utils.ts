import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import {
  Db,
  boards,
  companies,
  rawJobs,
  vacancies,
} from '@job-market/database';
import type { NewBoardRow } from '@job-market/database';
import { eq, inArray } from 'drizzle-orm';
import { Effect } from 'effect';

import type { ModelVacancyFields } from './raw-job-extractor.ts';
import type { ClaimedRawJob } from './raw-job.ts';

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
    hiringParty: 'employer',
    language: 'en',
    seniorities: ['senior'],
    experienceYearsMin: 5,
    workplace: 'remote',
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

export function runOnTestDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

const createdBoardIds: string[] = [];
const createdCompanyIds: string[] = [];

const insertBoard = Effect.fn('insertBoard')(function* (
  schedule: Pick<NewBoardRow, 'enabled' | 'intervalMinutes' | 'nextRunAt'>,
) {
  const db = yield* Db;
  const url = `https://boards.greenhouse.io/test-${randomUUID()}`;
  const [company] = yield* db
    .insert(companies)
    .values({ name: 'Test company' })
    .returning({ id: companies.id });
  assert.ok(company !== undefined);
  createdCompanyIds.push(company.id);
  const [board] = yield* db
    .insert(boards)
    .values({
      provider: 'greenhouse',
      url,
      name: 'Test board',
      companyId: company.id,
      ...schedule,
    })
    .returning({ id: boards.id });
  assert.ok(board !== undefined);
  createdBoardIds.push(board.id);
  return { id: board.id, url, companyId: company.id };
});

export function createBoard(
  schedule: Pick<NewBoardRow, 'enabled' | 'intervalMinutes' | 'nextRunAt'>,
) {
  return runOnTestDb(insertBoard(schedule));
}

export function createBoardWithJobs(titles: readonly string[]) {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const board = yield* insertBoard({});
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
      return { boardId: board.id, companyId: board.companyId };
    }),
  );
}

export function rawJobsOf(boardId: string) {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .select()
        .from(rawJobs)
        .where(eq(rawJobs.boardId, boardId))
        .orderBy(rawJobs.externalId);
    }),
  );
}

export function vacanciesOfCompany(companyId: string) {
  return runOnTestDb(
    Effect.gen(function* () {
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
    }),
  );
}

export function deleteCreatedBoards(): Promise<void> {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const boardIds = createdBoardIds.splice(0);
      const companyIds = createdCompanyIds.splice(0);
      if (boardIds.length > 0) {
        yield* db.delete(rawJobs).where(inArray(rawJobs.boardId, boardIds));
        yield* db.delete(boards).where(inArray(boards.id, boardIds));
      }
      if (companyIds.length > 0) {
        yield* db
          .delete(vacancies)
          .where(inArray(vacancies.companyId, companyIds));
        yield* db.delete(companies).where(inArray(companies.id, companyIds));
      }
    }),
  );
}
