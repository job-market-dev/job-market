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
  rawJobId: Schema.String,
  contentHash: Schema.String,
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
  | { readonly status: 'skipped' };
export class JobPipeline extends Context.Service<JobPipeline, {
  readonly run: (
    job: JobParseJob,
    deliveryCount: number,
  ) => Effect.Effect<JobRun, ExtractionError | GeoError | DbError>;
  readonly fail: (job: JobParseJob, error: unknown, deliveryCount: number) => Effect.Effect<void, DbError>;
}>()('@job-market/api-boards/JobPipeline') {
  static readonly layer: Layer<JobPipeline, never, Db | LanguageModel>;
}

// ===== @job-market/api-boards: внутренние сервисы =====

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
  static readonly layer: Layer<RawJobExtractor, never, Db | LanguageModel>;
}

// ===== @job-market/api-boards: запросы и сверка (не сервисы) =====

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

// ===== @job-market/vacancies: контракт вакансии =====

export const Seniority = Schema.Literals([
  'intern', 'junior', 'middle', 'senior', 'lead', 'principal', 'head',
]);
export const Workplace = Schema.Literals(['remote', 'hybrid', 'onsite']);
export const WorkHours = Schema.Literals(['full_time', 'part_time']);
export const ContractType = Schema.Literals(['employee', 'contractor', 'freelance', 'temporary']);
export const HiringParty = Schema.Literals(['employer', 'agency', 'unknown']);
export const SalaryPeriod = Schema.Literals(['hour', 'day', 'week', 'month', 'year']);

export const PlaceWords = Schema.Struct({
  raw: Schema.String,
  country: Schema.NullOr(Schema.String),
  city: Schema.NullOr(Schema.String),
  remote: Schema.Boolean,
});
export type PlaceWords = typeof PlaceWords.Type;

export const Salary = Schema.Struct({
  min: Schema.NullOr(Schema.Number),
  max: Schema.NullOr(Schema.Number),
  currency: Schema.NullOr(Schema.String),
  period: Schema.NullOr(SalaryPeriod),
  raw: Schema.NullOr(Schema.String),
  gross: Schema.NullOr(Schema.Boolean),
});
export type Salary = typeof Salary.Type;

export const VacancyFields = Schema.Struct({
  title: Schema.String.annotate({ description: 'Название роли как в вакансии.' }),
  company: Schema.NullOr(Schema.String),
  companyUrl: Schema.NullOr(Schema.String),
  hiringParty: HiringParty,
  occupationId: Schema.NullOr(Schema.String),
  suggestedOccupation: Schema.NullOr(Schema.String),
  language: Schema.String,
  seniorities: Schema.Array(Seniority),
  experienceYearsMin: Schema.NullOr(Schema.Int),
  workplace: Schema.NullOr(Workplace),
  places: Schema.Array(PlaceWords),
  workHours: Schema.Array(WorkHours),
  contractTypes: Schema.Array(ContractType),
  salary: Schema.NullOr(Salary),
  equity: Schema.NullOr(Schema.Boolean),
  skills: Schema.Array(Schema.Struct({ raw: Schema.String, required: Schema.Boolean })),
  languages: Schema.Array(Schema.Struct({ code: Schema.String, level: Schema.String })),
  relocation: Schema.NullOr(Schema.Boolean),
  visaSponsorship: Schema.NullOr(Schema.Boolean),
  apply: Schema.Struct({
    urls: Schema.Array(Schema.String),
    emails: Schema.Array(Schema.String),
    directMessage: Schema.Boolean,
  }),
  summary: Schema.String,
  responsibilities: Schema.Array(Schema.String),
  requirements: Schema.Array(Schema.String),
  benefits: Schema.Array(Schema.String),
});
export type VacancyFields = typeof VacancyFields.Type;

export declare const normalizeSalary: (salary: Salary) => Salary | undefined;

// ===== @job-market/vacancies: сервисы =====

export type VacancySource = 'api';
export type VacancyDraft = {
  readonly vacancyId: string | null;
  readonly source: VacancySource;
  readonly sourceUrl: string;
  readonly sourceName: string;
  readonly postedAt: Date;
  readonly companyId: string | null;
  readonly fields: VacancyFields;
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

export type OccupationLeaf = {
  readonly id: string;
  readonly path: readonly string[];
  readonly description: string;
};
export class OccupationCatalog extends Context.Service<OccupationCatalog, {
  readonly tree: Effect.Effect<readonly OccupationLeaf[], DbError>;
  readonly resolve: (occupationId: string | null) => Effect.Effect<string, DbError>;
}>()('@job-market/vacancies/OccupationCatalog') {
  static readonly layer: Layer<OccupationCatalog, never, Db>;
}
