import { Db, boards, companies, providerVacancies } from '@job-market/database';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { Context, Effect, Layer } from 'effect';

import { ProviderVacancyAlreadyParsed } from './provider-vacancy.ts';
import type {
  BoardProviderVacancy,
  ProviderVacancyToParse,
  UpsertedProviderVacancies,
} from './provider-vacancy.ts';

const NOTHING_UPSERTED: UpsertedProviderVacancies = {
  inserted: 0,
  pendingIds: [],
};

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
  updatedAt: sql`now()`,
};

const TO_PARSE_COLUMNS = {
  id: providerVacancies.id,
  status: providerVacancies.status,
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
  boardName: boards.name,
  companyId: boards.companyId,
  companyName: companies.name,
};

export class ProviderVacancies extends Context.Service<ProviderVacancies>()(
  '@job-market/boards/ProviderVacancies',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;

      const upsert = Effect.fn('ProviderVacancies.upsert')(function* (
        boardId: string,
        jobs: readonly (typeof BoardProviderVacancy.Type)[],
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
          .returning({
            id: providerVacancies.id,
            status: providerVacancies.status,
            inserted: sql<boolean>`xmax = 0`,
          });
        const upserted: UpsertedProviderVacancies = {
          inserted: rows.filter((row) => row.inserted).length,
          pendingIds: rows
            .filter((row) => row.status === 'pending')
            .map((row) => row.id),
        };
        return upserted;
      });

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

      const link = Effect.fn('ProviderVacancies.link')(function* (
        providerVacancyId: string,
        vacancyId: string,
      ) {
        const linked = yield* db
          .update(providerVacancies)
          .set({
            vacancyId,
            status: 'done',
            attempts: sql`${providerVacancies.attempts} + 1`,
            processedAt: sql`now()`,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(providerVacancies.id, providerVacancyId),
              eq(providerVacancies.status, 'pending'),
              isNull(providerVacancies.vacancyId),
            ),
          )
          .returning({ id: providerVacancies.id });
        if (linked.length === 0)
          return yield* new ProviderVacancyAlreadyParsed({ providerVacancyId });
      });

      const markFailed = Effect.fn('ProviderVacancies.markFailed')(function* (
        providerVacancyId: string,
        error: Error,
      ) {
        const marked = yield* db
          .update(providerVacancies)
          .set({
            status: 'failed',
            lastError: error.message,
            attempts: sql`${providerVacancies.attempts} + 1`,
            processedAt: sql`now()`,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(providerVacancies.id, providerVacancyId),
              eq(providerVacancies.status, 'pending'),
            ),
          )
          .returning({ id: providerVacancies.id });
        return marked.length > 0;
      });

      return { upsert, load, link, markFailed };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
