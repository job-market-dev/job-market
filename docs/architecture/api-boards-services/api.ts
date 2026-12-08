// Публичные сигнатуры пакетов домена досок API. Исходник для агента: на странице не показывается,
// описание для людей — карточки в README.md.

// ===== @job-market/api-boards =====

/** Сообщения очередей. `v` — версия формы. */
export const boardFetchMessageSchema: z.ZodType<BoardFetchJob>;
export const jobParseMessageSchema: z.ZodType<JobParseJob>;
export type BoardFetchJob = { readonly v: 1; readonly boardId: string };
export type JobParseJob = { readonly v: 1; readonly apiJobId: string; readonly attempt: number };

/** Задание для очереди: тело, ключ идемпотентности и пауза. */
export type QueuedJob<T> = { readonly body: T; readonly key: string; readonly delaySeconds: number };

/** Планировщик: доски, которые пора опросить. Ключ — `boardId:now`. */
export function planBoards(
  db: Database,
  options: { readonly now: Date; readonly limit?: number },
): Promise<Error | readonly QueuedJob<BoardFetchJob>[]>;

/** Опрос одной доски. `skipped` — доски нет или она выключена. */
export function fetchBoard(
  db: Database,
  job: BoardFetchJob,
  deps: { readonly providers: Providers; readonly now: Date },
): Promise<Error | FetchBoardResult>;

export type FetchBoardResult = {
  readonly status: 'done' | 'failed' | 'skipped';
  readonly inserted: number;
  readonly updated: number;
  readonly closed: number;
  /** Задания разбора строк, ставших `pending`; ключ `apiJobId:0`. */
  readonly parseJobs: readonly QueuedJob<JobParseJob>[];
};

/** Разбор одной вакансии доски. */
export function parseJob(
  db: Database,
  job: JobParseJob,
  deps: { readonly now: Date; readonly model?: LanguageModel },
): Promise<Error | ParseJobResult>;

export type ParseJobResult =
  | { readonly status: 'done'; readonly vacancyId: string; readonly duplicateOfId: string | null }
  | { readonly status: 'retrying'; readonly retry: QueuedJob<JobParseJob> }
  | { readonly status: 'failed' | 'skipped' };

/** Клиенты провайдеров по имени `api_boards.provider`. */
export type Providers = Readonly<Record<Provider, ProviderClient>>;
export function createProviders(http: HttpClient): Providers;

export type ProviderClient = {
  /** Все открытые вакансии доски одним запросом. */
  readonly listJobs: (boardToken: string) => Promise<ProviderError | readonly ProviderJob[]>;
};

export type ProviderJob = {
  readonly externalId: string;
  readonly url: string;
  readonly title: string;
  readonly location: string | null;
  /** Описание в Markdown. */
  readonly content: string;
  readonly publishedAt: Date;
  /** Ответ провайдера по вакансии как есть. */
  readonly raw: unknown;
};

/** Сбой запроса к провайдеру или ответ не по схеме. */
export class ProviderError extends Error {}

// ===== @job-market/db, папка src/api-boards =====

/** Доски с `next_run_at ≤ now`: сдвигает им `next_run_at`, `FOR UPDATE SKIP LOCKED`. */
export function claimDueBoards(
  db: Database,
  options: { readonly now: Date; readonly limit: number },
): Promise<Error | readonly ClaimedBoard[]>;

export function getBoard(db: Database, id: string): Promise<Error | BoardRow | undefined>;

/** Сверка ответа с `api_jobs` доски по таблице «Сверка ответа». */
export function syncBoardJobs(
  tx: Database,
  boardId: string,
  jobs: readonly ProviderJobToSave[],
  now: Date,
): Promise<SyncSummary>;

export type SyncSummary = {
  readonly inserted: number;
  readonly updated: number;
  readonly closed: number;
  /** Id строк, ставших `pending`. */
  readonly pendingIds: readonly string[];
};

/** Строка `api_board_runs` и поля расписания доски одной транзакцией. */
export function recordBoardRun(
  db: Database,
  boardId: string,
  schedule: BoardSchedule,
  run: BoardRunToSave,
): Promise<Error | undefined>;

/** Взять строку в разбор: `pending` или `processing` с `claimed_at < staleBefore`. */
export function claimApiJob(
  db: Database,
  id: string,
  options: { readonly now: Date; readonly staleBefore: Date },
): Promise<Error | ClaimedApiJob | undefined>;

/** Итог разбора: `vacancy_id`, `status = 'done'`, `processed_at`. */
export function linkApiJob(tx: Database, id: string, vacancyId: string, now: Date): Promise<void>;

/** Неудачная попытка: `pending` или `failed` с `last_error`. */
export function releaseApiJob(
  db: Database,
  id: string,
  state: { readonly status: 'pending' | 'failed'; readonly error: string; readonly now: Date },
): Promise<Error | undefined>;

// ===== @job-market/db, папка src/vacancy =====

/**
 * Вакансия с местами. Есть `vacancyId` — обновляет её, иначе вставляет новую. Ищет оригинал
 * среди открытых вакансий и ставит `duplicate_of_id`. Пишет в транзакции вызывающего.
 */
export function saveVacancy(tx: Database, vacancy: VacancyToSave): Promise<SavedVacancy>;

export type VacancyToSave = {
  readonly vacancyId: string | null;
  readonly source: VacancySource;
  readonly sourceUrl: string;
  readonly sourceName: string;
  readonly postedAt: Date;
  readonly companyId: string | null;
  readonly role: ExtractedRole;
  readonly places: LocatedPlaces;
};

export type SavedVacancy = { readonly vacancyId: string; readonly duplicateOfId: string | null };
