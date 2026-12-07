import type { ConnectorId } from '@job-market/connectors';
import { Db, sourceRuns, sources } from '@job-market/db';
import type { NewSourceRow, NewSourceRunRow } from '@job-market/db';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { Effect, Option } from 'effect';

import { TICK_LIMIT } from './schedule.ts';

export type ClaimedSource = {
  readonly id: string;
  readonly previousRunAt: Date;
};

export type DueSourcesQuery = {
  readonly now: Date;
  readonly connectorIds: readonly ConnectorId[];
};

export type SourceSchedule = Readonly<
  Partial<
    Pick<
      NewSourceRow,
      | 'lastFetchedAt'
      | 'lastSuccessAt'
      | 'consecutiveFailures'
      | 'lastError'
      | 'nextRunAt'
    >
  >
>;

export type SourceRunToSave = Readonly<
  Pick<NewSourceRunRow, 'status' | 'inserted' | 'error' | 'startedAt'>
>;

export const claimDueSources = Effect.fn('claimDueSources')(function* (
  query: DueSourcesQuery,
) {
  const { now, connectorIds } = query;
  if (connectorIds.length === 0) return [];
  const db = yield* Db;
  const due = db
    .select({
      id: sources.id,
      previousRunAt: sql<Date>`${sources.nextRunAt}`
        .mapWith(sources.nextRunAt)
        .as('previous_run_at'),
    })
    .from(sources)
    .where(
      and(
        eq(sources.enabled, true),
        lte(sources.nextRunAt, now),
        inArray(sources.connector, [...connectorIds]),
      ),
    )
    .orderBy(asc(sources.nextRunAt), asc(sources.id))
    .limit(TICK_LIMIT)
    .for('update', { skipLocked: true })
    .as('due');
  const claimed: readonly ClaimedSource[] = yield* db
    .update(sources)
    .set({
      nextRunAt: sql`${now.toISOString()}::timestamptz + make_interval(mins => ${sources.intervalMinutes})`,
    })
    .from(due)
    .where(eq(sources.id, due.id))
    .returning({ id: sources.id, previousRunAt: due.previousRunAt });
  return claimed;
});

export const releaseSources = Effect.fn('releaseSources')(function* (
  claimed: readonly ClaimedSource[],
) {
  if (claimed.length === 0) return;
  const db = yield* Db;
  const rows = JSON.stringify(
    claimed.map(({ id, previousRunAt }) => ({
      id,
      previous_run_at: previousRunAt.toISOString(),
    })),
  );
  yield* db
    .update(sources)
    .set({ nextRunAt: sql`released.previous_run_at` })
    .from(
      sql`jsonb_to_recordset(${rows}::jsonb) as released(id uuid, previous_run_at timestamptz)`,
    )
    .where(sql`${sources.id} = released.id`);
});

export const getSource = Effect.fn('getSource')(function* (id: string) {
  const db = yield* Db;
  const [row] = yield* db.select().from(sources).where(eq(sources.id, id));
  return Option.fromNullishOr(row);
});

export const recordDrain = Effect.fn('recordDrain')(function* (
  sourceId: string,
  schedule: SourceSchedule,
  run: SourceRunToSave,
) {
  const db = yield* Db;
  yield* db.transaction((tx) =>
    Effect.gen(function* () {
      yield* tx
        .update(sources)
        .set({ ...schedule })
        .where(eq(sources.id, sourceId));
      yield* tx.insert(sourceRuns).values({ ...run, sourceId });
    }),
  );
});
