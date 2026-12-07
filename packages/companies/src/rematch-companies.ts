import { Db, vacancies } from '@job-market/db';
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { Effect } from 'effect';

import { keysOf } from './company-keys.ts';
import { lockKeys, resolveCompany } from './resolve-company.ts';

export type RematchOptions = {
  readonly batchSize?: number;
  readonly publicationIds?: readonly string[];
};

export type RematchSummary = {
  readonly processed: number;
  readonly changed: number;
  readonly created: number;
  readonly withoutCompany: number;
};

type Row = {
  readonly id: string;
  readonly company: string | null;
  readonly companyUrl: string | null;
  readonly companyId: string | null;
};

type Counts = { changed: number; created: number; withoutCompany: number };

const readBatch = Effect.fn('readBatch')(function* (
  cursor: string | undefined,
  { batchSize = 500, publicationIds }: RematchOptions,
) {
  const db = yield* Db;
  const conditions: SQL[] = [];
  if (cursor !== undefined) conditions.push(gt(vacancies.id, cursor));
  if (publicationIds !== undefined) {
    conditions.push(inArray(vacancies.publicationId, [...publicationIds]));
  }
  const rows: readonly Row[] = yield* db
    .select({
      id: vacancies.id,
      company: vacancies.company,
      companyUrl: vacancies.companyUrl,
      companyId: vacancies.companyId,
    })
    .from(vacancies)
    .where(and(...conditions))
    .orderBy(asc(vacancies.id))
    .limit(batchSize);
  return rows;
});

const rematchBatch = Effect.fn('rematchBatch')(function* (
  batch: readonly Row[],
  counts: Counts,
) {
  const db = yield* Db;
  yield* lockKeys(batch.flatMap((row) => keysOf(row.company, row.companyUrl)));
  for (const row of batch) {
    const match = yield* resolveCompany(row);
    const companyId = match?.companyId ?? null;
    if (match === null) counts.withoutCompany += 1;
    if (match?.created === true) counts.created += 1;
    if (companyId === row.companyId) continue;
    yield* db
      .update(vacancies)
      .set({ companyId })
      .where(eq(vacancies.id, row.id));
    counts.changed += 1;
  }
});

export const rematchCompanies = Effect.fn('rematchCompanies')(function* (
  options: RematchOptions = {},
) {
  const db = yield* Db;
  const counts: Counts = { changed: 0, created: 0, withoutCompany: 0 };
  let processed = 0;
  let cursor: string | undefined;
  for (;;) {
    const batch = yield* readBatch(cursor, options);
    if (batch.length === 0) break;
    yield* db.transaction(() => rematchBatch(batch, counts));
    processed += batch.length;
    cursor = batch.at(-1)?.id;
  }
  const summary: RematchSummary = { processed, ...counts };
  return summary;
});
