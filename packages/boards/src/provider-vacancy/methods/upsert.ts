import { Db, providerVacancies } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import type { NewProviderVacancy } from '../schemas.ts';
import type { UpsertedProviderVacancies } from '../types.ts';

const NOTHING_UPSERTED: UpsertedProviderVacancies = {
  inserted: 0,
  changed: 0,
  pending: [],
  reopenedVacancyIds: [],
};

const CONTENT_CHANGED = sql`${providerVacancies.contentHash} <> excluded.content_hash`;

const UPDATED_ON_CONFLICT = {
  url: sql`excluded.url`,
  title: sql`excluded.title`,
  locations: sql`excluded.locations`,
  workplace: sql`excluded.workplace`,
  salaryMin: sql`excluded.salary_min`,
  salaryMax: sql`excluded.salary_max`,
  salaryCurrency: sql`excluded.salary_currency`,
  salaryPeriod: sql`excluded.salary_period`,
  content: sql`excluded.content`,
  publishedAt: sql`excluded.published_at`,
  expiresAt: sql`excluded.expires_at`,
  raw: sql`excluded.raw`,
  contentHash: sql`excluded.content_hash`,
  status: sql`CASE WHEN ${CONTENT_CHANGED} THEN 'pending' ELSE ${providerVacancies.status} END`,
  lastError: sql`CASE WHEN ${CONTENT_CHANGED} THEN NULL ELSE ${providerVacancies.lastError} END`,
  closedAt: null,
  updatedAt: sql`now()`,
};

const PREVIOUS = sql`(SELECT previous FROM ${providerVacancies} AS previous WHERE previous.id = ${providerVacancies.id})`;

const UPSERTED_COLUMNS = {
  id: providerVacancies.id,
  status: providerVacancies.status,
  contentHash: providerVacancies.contentHash,
  vacancyId: providerVacancies.vacancyId,
  inserted: sql<boolean>`xmax = 0`,
  changed: sql<boolean>`xmax <> 0 AND (${PREVIOUS}).content_hash <> ${providerVacancies.contentHash}`,
  reopened: sql<boolean>`xmax <> 0 AND (${PREVIOUS}).closed_at IS NOT NULL`,
};

type UpsertedRow = {
  readonly id: string;
  readonly status: string;
  readonly contentHash: string;
  readonly vacancyId: string | null;
  readonly inserted: boolean;
  readonly changed: boolean;
  readonly reopened: boolean;
};

// Postgres держит весь INSERT с параметрами в памяти. Доска на тысячи вакансий
// (content + raw) одним запросом даёт сотни мегабайт и «out of memory» на базе,
// поэтому пишем частями.
const ROWS_PER_INSERT = 100;

function chunksOf<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size)
    chunks.push(items.slice(start, start + size));
  return chunks;
}

function upsertedOf(rows: readonly UpsertedRow[]): UpsertedProviderVacancies {
  return {
    inserted: rows.filter((row) => row.inserted).length,
    changed: rows.filter((row) => row.changed).length,
    pending: rows
      .filter((row) => row.status === 'pending')
      .map((row) => ({ id: row.id, contentHash: row.contentHash })),
    reopenedVacancyIds: rows.flatMap((row) =>
      row.reopened && row.vacancyId !== null ? [row.vacancyId] : [],
    ),
  };
}

export const upsert = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('ProviderVacancies.upsert')(function* (
    boardId: string,
    jobs: readonly NewProviderVacancy[],
  ) {
    if (jobs.length === 0) return NOTHING_UPSERTED;
    const chunks = yield* Effect.forEach(
      chunksOf(jobs, ROWS_PER_INSERT),
      (chunk) =>
        db
          .insert(providerVacancies)
          .values(
            chunk.map((job) => ({
              ...job,
              boardId,
              locations: [...job.locations],
            })),
          )
          .onConflictDoUpdate({
            target: [providerVacancies.boardId, providerVacancies.externalId],
            set: UPDATED_ON_CONFLICT,
          })
          .returning(UPSERTED_COLUMNS),
      { concurrency: 1 },
    );
    return upsertedOf(chunks.flat());
  });
});
