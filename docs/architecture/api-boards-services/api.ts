// Публичные и внутренние сервисы домена досок API на effect@4.1.4. Исходник для агента: на
// странице не показывается, описание для людей — README.md.
import type { Context, Effect, Schema } from 'effect';

// ===== @job-market/db =====

/** Сбой запроса к базе. */
export type DbError = SqlError | EffectDrizzleQueryError;

// ===== @job-market/api-boards: сообщения и очереди =====

export const BoardFetchJob = Schema.Struct({ v: Schema.Literal(1), boardId: Schema.String });
export type BoardFetchJob = typeof BoardFetchJob.Type;
export const JobParseJob = Schema.Struct({
  v: Schema.Literal(1),
  apiJobId: Schema.String,
  attempt: Schema.Int,
});
export type JobParseJob = typeof JobParseJob.Type;

export type Queued<Job> = { readonly body: Job; readonly key: string; readonly delay?: Duration };
export type JobQueue<Job> = {
  readonly enqueue: (jobs: readonly Queued<Job>[]) => Effect.Effect<void, EnqueueError>;
};
/** Без слоя в пакете: реализацию даёт apps/web. */
export class BoardFetchQueue extends Context.Service<BoardFetchQueue, JobQueue<BoardFetchJob>>()(
  '@job-market/api-boards/BoardFetchQueue',
) {}
export class JobParseQueue extends Context.Service<JobParseQueue, JobQueue<JobParseJob>>()(
  '@job-market/api-boards/JobParseQueue',
) {}
export class EnqueueError extends Schema.TaggedError<EnqueueError>()('EnqueueError', {
  cause: Schema.Defect(),
}) {}

// ===== @job-market/api-boards: публичные сервисы =====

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
  | { readonly status: 'retrying' | 'failed' | 'skipped' };
export class JobPipeline extends Context.Service<JobPipeline, {
  readonly run: (job: JobParseJob) => Effect.Effect<JobRun, DbError | EnqueueError>;
}>()('@job-market/api-boards/JobPipeline') {
  static readonly layer: Layer<JobPipeline, never, Db | JobParseQueue | LanguageModel>;
}

// ===== @job-market/api-boards: внутренние сервисы =====

export type ProviderJob = {
  readonly externalId: string;
  readonly url: string;
  readonly title: string;
  readonly location: string | null;
  readonly content: string;
  readonly publishedAt: Date;
  readonly raw: unknown;
};
export class ProviderError extends Schema.TaggedError<ProviderError>()('ProviderError', {
  provider: Schema.String,
  boardToken: Schema.String,
  cause: Schema.Defect(),
}) {}

class BoardStore extends Context.Service<BoardStore, {
  readonly claimDue: (limit: number) => Effect.Effect<readonly DueBoard[], DbError>;
  readonly get: (boardId: string) => Effect.Effect<Board | undefined, DbError>;
  readonly recordRun: (boardId: string, run: BoardRunToSave) => Effect.Effect<void, DbError>;
}>()('@job-market/api-boards/BoardStore') {}

class ApiJobStore extends Context.Service<ApiJobStore, {
  readonly reconcile: (
    board: Board,
    jobs: readonly ProviderJob[],
  ) => Effect.Effect<
    { readonly pendingIds: readonly string[]; readonly closedVacancyIds: readonly string[]; readonly inserted: number; readonly updated: number },
    DbError
  >;
  readonly claim: (apiJobId: string) => Effect.Effect<ClaimedApiJob | undefined, DbError>;
  readonly link: (apiJobId: string, vacancyId: string) => Effect.Effect<void, DbError>;
  readonly release: (
    apiJobId: string,
    state: { readonly status: 'pending' | 'failed'; readonly error: string },
  ) => Effect.Effect<void, DbError>;
}>()('@job-market/api-boards/ApiJobStore') {}

class JobBoardProvider extends Context.Service<JobBoardProvider, {
  readonly listJobs: (board: Board) => Effect.Effect<readonly ProviderJob[], ProviderError>;
}>()('@job-market/api-boards/JobBoardProvider') {}

class GreenhouseClient extends Context.Service<GreenhouseClient, {
  readonly fetchJobs: (boardToken: string) => Effect.Effect<readonly GreenhouseJob[], ProviderError>;
}>()('@job-market/api-boards/GreenhouseClient') {}

// ===== @job-market/vacancies =====

export type VacancySource = 'api';
export type VacancyDraft = {
  readonly vacancyId: string | null;
  readonly source: VacancySource;
  readonly sourceUrl: string;
  readonly sourceName: string;
  readonly postedAt: Date;
  readonly companyId: string | null;
  readonly fields: ExtractedVacancy;
  readonly places: LocatedPlaces;
};
export class VacancyStore extends Context.Service<VacancyStore, {
  readonly save: (
    draft: VacancyDraft,
  ) => Effect.Effect<{ readonly vacancyId: string; readonly duplicateOfId: string | null }, DbError>;
  readonly close: (vacancyIds: readonly string[]) => Effect.Effect<void, DbError>;
}>()('@job-market/vacancies/VacancyStore') {
  static readonly layer: Layer<VacancyStore, never, Db>;
}

export class GeoError extends Schema.TaggedError<GeoError>()('GeoError', {
  cause: Schema.Defect(),
}) {}
export class VacancyLocator extends Context.Service<VacancyLocator, {
  readonly locate: (places: readonly PlaceWords[]) => Effect.Effect<LocatedPlaces, GeoError>;
}>()('@job-market/vacancies/VacancyLocator') {
  static readonly layer: Layer<VacancyLocator, never, Db>;
}

// ===== @job-market/extractor =====

export type VacancyText = {
  readonly source: VacancySource;
  readonly text: string;
  readonly postedAt: Date;
  readonly sourceName: string;
};
export class Extractor extends Context.Service<Extractor, {
  readonly extract: (
    input: VacancyText,
  ) => Effect.Effect<readonly ExtractedVacancy[], ExtractionError>;
}>()('@job-market/extractor/Extractor') {}
