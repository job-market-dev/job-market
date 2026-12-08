import { Schema } from 'effect';

const UTC_MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;

export const boardCursorSchema = Schema.Struct({
  publishedAfter: Schema.String.check(Schema.isPattern(UTC_MOMENT)),
});

export type BoardCursor = typeof boardCursorSchema.Type;

type FreshJobs<Job> = {
  readonly fresh: readonly Job[];
  readonly cursor: BoardCursor | null;
};

export function selectFresh<Job>(
  jobs: readonly Job[],
  cursor: BoardCursor | null,
  publishedAt: (job: Job) => Date,
): FreshJobs<Job> {
  const after = cursor === null ? null : Date.parse(cursor.publishedAfter);
  const fresh = jobs.filter(
    (job) => after === null || publishedAt(job).getTime() > after,
  );
  const latest = Math.max(...fresh.map((job) => publishedAt(job).getTime()));
  return {
    fresh,
    cursor: Number.isFinite(latest)
      ? { publishedAfter: new Date(latest).toISOString() }
      : cursor,
  };
}
