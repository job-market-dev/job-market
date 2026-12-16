import { Db, boards, companies, providerVacancies } from '@job-market/database';
import { and, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { Context, Effect, Layer } from 'effect';

import { ProviderVacancyAlreadyParsed } from './provider-vacancy.ts';
import type {
  ClosedProviderVacancies,
  NewProviderVacancy,
  ProviderVacancyToParse,
  UpsertedProviderVacancies,
} from './provider-vacancy.ts';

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

const TO_PARSE_COLUMNS = {
  id: providerVacancies.id,
  status: providerVacancies.status,
  vacancyId: providerVacancies.vacancyId,
  contentHash: providerVacancies.contentHash,
  url: providerVacancies.url,
  title: providerVacancies.title,
  locations: providerVacancies.locations,
  workplace: providerVacancies.workplace,
  salaryMin: providerVacancies.salaryMin,
  salaryMax: providerVacancies.salaryMax,
  salaryCurrency: providerVacancies.salaryCurrency,
  salaryPeriod: providerVacancies.salaryPeriod,
  content: providerVacancies.content,
  publishedAt: providerVacancies.publishedAt,
  expiresAt: providerVacancies.expiresAt,
  closedAt: providerVacancies.closedAt,
  boardName: boards.name,
  companyId: boards.companyId,
  companyName: companies.name,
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

function closedOf(
  rows: readonly { readonly vacancyId: string | null }[],
): ClosedProviderVacancies {
  return {
    closed: rows.length,
    vacancyIds: rows.flatMap((row) =>
      row.vacancyId === null ? [] : [row.vacancyId],
    ),
  };
}

const IS_OPEN = isNull(providerVacancies.closedAt);

const PARSE_FINISHED = {
  attempts: sql`${providerVacancies.attempts} + 1`,
  processedAt: sql`now()`,
  updatedAt: sql`now()`,
};

function pendingWithHash(providerVacancyId: string, contentHash: string) {
  return and(
    eq(providerVacancies.id, providerVacancyId),
    eq(providerVacancies.status, 'pending'),
    eq(providerVacancies.contentHash, contentHash),
  );
}

export class ProviderVacancies extends Context.Service<ProviderVacancies>()(
  '@job-market/boards/ProviderVacancies',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;

      const upsert = Effect.fn('ProviderVacancies.upsert')(function* (
        boardId: string,
        jobs: readonly (typeof NewProviderVacancy.Type)[],
      ) {
        if (jobs.length === 0) return NOTHING_UPSERTED;
        const rows = yield* db
          .insert(providerVacancies)
          .values(
            jobs.map((job) => ({
              ...job,
              boardId,
              locations: [...job.locations],
            })),
          )
          .onConflictDoUpdate({
            target: [providerVacancies.boardId, providerVacancies.externalId],
            set: UPDATED_ON_CONFLICT,
          })
          .returning(UPSERTED_COLUMNS);
        return upsertedOf(rows);
      });

      const closeMissing = Effect.fn('ProviderVacancies.closeMissing')(
        function* (boardId: string, externalIds: readonly string[]) {
          const rows = yield* db
            .update(providerVacancies)
            .set({ closedAt: sql`now()`, updatedAt: sql`now()` })
            .where(
              and(
                eq(providerVacancies.boardId, boardId),
                IS_OPEN,
                notInArray(providerVacancies.externalId, [...externalIds]),
              ),
            )
            .returning({ vacancyId: providerVacancies.vacancyId });
          return closedOf(rows);
        },
      );

      const load = Effect.fn('ProviderVacancies.load')(function* (
        providerVacancyId: string,
      ) {
        const [row]: readonly ProviderVacancyToParse[] = yield* db
          .select(TO_PARSE_COLUMNS)
          .from(providerVacancies)
          .innerJoin(boards, eq(boards.id, providerVacancies.boardId))
          .innerJoin(companies, eq(companies.id, boards.companyId))
          .where(eq(providerVacancies.id, providerVacancyId));
        return row;
      });

      const lockToLink = Effect.fn('ProviderVacancies.lockToLink')(function* (
        providerVacancyId: string,
        contentHash: string,
      ) {
        const locked = yield* db
          .select({ id: providerVacancies.id })
          .from(providerVacancies)
          .where(and(pendingWithHash(providerVacancyId, contentHash), IS_OPEN))
          .for('update');
        if (locked.length === 0)
          return yield* new ProviderVacancyAlreadyParsed({ providerVacancyId });
      });

      const link = Effect.fn('ProviderVacancies.link')(function* (
        providerVacancyId: string,
        vacancyId: string,
      ) {
        yield* db
          .update(providerVacancies)
          .set({ ...PARSE_FINISHED, vacancyId, status: 'done' })
          .where(eq(providerVacancies.id, providerVacancyId));
      });

      const markFailed = Effect.fn('ProviderVacancies.markFailed')(function* (
        providerVacancyId: string,
        contentHash: string,
        error: Error,
      ) {
        const marked = yield* db
          .update(providerVacancies)
          .set({
            ...PARSE_FINISHED,
            status: 'failed',
            lastError: error.message,
          })
          .where(pendingWithHash(providerVacancyId, contentHash))
          .returning({ id: providerVacancies.id });
        return marked.length > 0;
      });

      return { upsert, closeMissing, load, lockToLink, link, markFailed };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
