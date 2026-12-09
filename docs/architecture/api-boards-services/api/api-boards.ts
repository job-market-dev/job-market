import type { Context, Effect, Schema } from 'effect';

export const BoardFetchJob = Schema.Struct({ v: Schema.Literal(1), boardId: Schema.String });
export type BoardFetchJob = typeof BoardFetchJob.Type;
export const JobParseJob = Schema.Struct({
  v: Schema.Literal(1),
  rawJobId: Schema.String,
  contentHash: Schema.String,
});
export type JobParseJob = typeof JobParseJob.Type;

export type Queued<Job> = { readonly body: Job; readonly key: string; readonly delay?: Duration };
export type JobQueue<Job> = {
  readonly enqueue: (jobs: readonly Queued<Job>[]) => Effect.Effect<void, EnqueueError>;
};
export class BoardFetchQueue extends Context.Service<BoardFetchQueue, JobQueue<BoardFetchJob>>()(
  '@job-market/api-boards/BoardFetchQueue',
) {}
export class JobParseQueue extends Context.Service<JobParseQueue, JobQueue<JobParseJob>>()(
  '@job-market/api-boards/JobParseQueue',
) {}
export class EnqueueError extends Schema.TaggedError<EnqueueError>()('EnqueueError', {
  cause: Schema.Defect(),
}) {}

export class BoardScheduler extends Context.Service<BoardScheduler, {
  readonly tick: Effect.Effect<{ readonly queued: number }, DbError | EnqueueError>;
}>()('@job-market/api-boards/BoardScheduler') {
  static readonly layer: Layer<BoardScheduler, never, Db | BoardFetchQueue>;
}

export type BoardRun = {
  readonly status: 'done' | 'failed' | 'skipped';
  readonly inserted: number;
  readonly updated: number;
  readonly closed: number;
};
export class BoardPipeline extends Context.Service<BoardPipeline, {
  readonly run: (boardId: string) => Effect.Effect<BoardRun, DbError | EnqueueError>;
}>()('@job-market/api-boards/BoardPipeline') {
  static readonly layer: Layer<BoardPipeline, never, Db | JobParseQueue>;
}

export type JobRun =
  | { readonly status: 'done'; readonly vacancyId: string; readonly duplicateOfId: string | null }
  | { readonly status: 'skipped' };
export class JobPipeline extends Context.Service<JobPipeline, {
  readonly run: (
    job: JobParseJob,
    deliveryCount: number,
  ) => Effect.Effect<JobRun, ExtractionError | GeoError | DbError>;
  readonly fail: (job: JobParseJob, error: unknown, deliveryCount: number) => Effect.Effect<void, DbError>;
}>()('@job-market/api-boards/JobPipeline') {
  static readonly layer: Layer<JobPipeline, never, Db>;
}

export type BoardJob = {
  readonly externalId: string;
  readonly url: string;
  readonly title: string;
  readonly locations: readonly string[];
  readonly content: string;
  readonly publishedAt: Date;
  readonly expiresAt: Date | null;
  readonly closed: boolean;
  readonly workplace: typeof Workplace.Type | null;
  readonly salary: Salary | null;
  readonly raw: unknown;
  readonly contentHash: string;
};
export class BoardFetchError extends Schema.TaggedError<BoardFetchError>()('BoardFetchError', {
  provider: Schema.Literals(['greenhouse', 'ashby']),
  url: Schema.String,
  cause: Schema.Defect(),
}) {}
class BoardFetcher extends Context.Service<BoardFetcher, {
  readonly fetchJobs: (board: Board) => Effect.Effect<readonly BoardJob[], BoardFetchError>;
}>()('@job-market/api-boards/BoardFetcher') {
  static readonly layer: Layer<BoardFetcher>;
}
declare const fetchGreenhouseJobs: (
  boardUrl: string,
) => Effect.Effect<readonly BoardJob[], BoardFetchError, HttpClient>;
declare const fetchAshbyJobs: (
  boardUrl: string,
) => Effect.Effect<readonly BoardJob[], BoardFetchError, HttpClient>;

export class ExtractionError extends Schema.TaggedError<ExtractionError>()('ExtractionError', {
  rawJobId: Schema.String,
  cause: Schema.Defect(),
}) {}
class RawJobExtractor extends Context.Service<RawJobExtractor, {
  readonly extract: (job: ClaimedRawJob) => Effect.Effect<VacancyFields, ExtractionError | DbError>;
}>()('@job-market/api-boards/RawJobExtractor') {
  static readonly layer: Layer<RawJobExtractor, never, Db>;
}

declare const makeBoardQueries: Effect.Effect<
  {
    readonly claimDueBoards: (limit: number) => Effect.Effect<readonly string[], DbError>;
    readonly get: (boardId: string) => Effect.Effect<Board | undefined, DbError>;
    readonly recordRun: (boardId: string, run: BoardRunToSave) => Effect.Effect<void, DbError>;
  },
  never,
  Db
>;

export type StoredRawJob = {
  readonly id: string;
  readonly externalId: string;
  readonly contentHash: string;
  readonly closedAt: Date | null;
  readonly vacancyId: string | null;
};
export type BoardJobsDiff = {
  readonly inserts: readonly BoardJob[];
  readonly changed: readonly { readonly rawJobId: string; readonly job: BoardJob }[];
  readonly unchanged: readonly { readonly rawJobId: string; readonly raw: unknown }[];
  readonly reopenIds: readonly string[];
  readonly closeIds: readonly string[];
  readonly closedVacancyIds: readonly string[];
};
declare const diffBoardJobs: (stored: readonly StoredRawJob[], fetched: readonly BoardJob[]) => BoardJobsDiff;

declare const makeRawJobQueries: Effect.Effect<
  {
    readonly listForBoard: (boardId: string) => Effect.Effect<readonly StoredRawJob[], DbError>;
    readonly applyDiff: (
      boardId: string,
      diff: BoardJobsDiff,
    ) => Effect.Effect<
      {
        readonly pending: readonly {
          readonly id: string;
          readonly externalId: string;
          readonly contentHash: string;
        }[];
      },
      DbError
    >;
    readonly load: (rawJobId: string) => Effect.Effect<ClaimedRawJob | undefined, DbError>;
    readonly link: (rawJobId: string, vacancyId: string, attempts: number) => Effect.Effect<void, DbError>;
    readonly markFailed: (rawJobId: string, error: string, attempts: number) => Effect.Effect<void, DbError>;
  },
  never,
  Db
>;
