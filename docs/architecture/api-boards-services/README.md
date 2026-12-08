# Сервисы домена досок API

Домен собирает вакансии с досок компаний у провайдеров с открытым API и превращает каждую в строку
`vacancies`. Логика домена — пакет `@job-market/api-boards`; доступ к таблицам — `@job-market/db`;
извлечение полей и места — пакеты ядра. Точки входа — три маршрута `apps/web` на Vercel: крон и две
очереди. Схема таблиц — [ingestion-schema](../ingestion-schema/README.md).

## Пакеты

| Пакет | Путь | Отвечает за | Зависит от |
| --- | --- | --- | --- |
| `@job-market/api-boards` | `packages/api-boards` | Планирование опросов, опрос доски, клиенты провайдеров, разбор вакансии. Решает, что писать; в очереди не отправляет, а возвращает задания. | `db`, `extractor`, `geo`, `http-client`, `logger` |
| `@job-market/db` | `packages/db` | Таблицы и запросы: папка `src/api-boards` — доски, их вакансии и опросы; папка `src/vacancy` — запись вакансии и дубли. Ничего не решает, пишет переданное. | `drizzle-orm`, `pg` |
| `@job-market/extractor` | `packages/extractor` | Поля вакансии моделью по тексту и дереву профессий. | `ai`, `zod` |
| `@job-market/geo` | `packages/geo` | Сведение мест к гео-справочнику. | `db` |
| `@job-market/http-client` | `packages/http-client` | HTTP-запросы с таймаутом и ошибками значением. | — |
| `apps/web` | `apps/web` | Маршруты крона и очередей, отправка заданий в Vercel Queues. | `api-boards`, `db`, `@vercel/queue` |

## Компоненты

@diagram components.mmd

| Компонент | Пакет | Точка входа | Что делает |
| --- | --- | --- | --- |
| `cron api-boards` | `apps/web` | `GET /api/cron/api-boards` | Зовёт `planBoards`, отправляет задания в `api-board-fetch`. |
| `queue api-board-fetch` | `apps/web` | `POST /api/queues/api-board-fetch` | Проверяет сообщение схемой, зовёт `fetchBoard`, отправляет задания разбора. |
| `queue api-job-parse` | `apps/web` | `POST /api/queues/api-job-parse` | Проверяет сообщение схемой, зовёт `parseJob`, отправляет повтор. |
| `sendApiBoardJobs` | `apps/web` | `src/api-boards/queue.ts` | Отправляет задания в топик пачками по 100. |
| `planBoards` | `api-boards` | `src/plan-boards.ts` | Берёт доски, которые пора опросить, и возвращает задания опроса. |
| `fetchBoard` | `api-boards` | `src/fetch-board.ts` | Читает доску у провайдера, сверяет со строками `api_jobs`, пишет итог опроса и расписание, возвращает задания разбора. |
| `greenhouseClient` | `api-boards` | `src/providers/greenhouse.ts` | Один запрос к Greenhouse: все открытые вакансии доски в форме `ProviderJob`. |
| `parseJob` | `api-boards` | `src/parse-job.ts` | Берёт строку в разбор, извлекает поля, сводит места, создаёт или обновляет вакансию. |
| `toModelInput` | `api-boards` | `src/parse-job.ts` | Строка `api_jobs` и доска → вход экстрактора. |
| `claimDueBoards`, `getBoard`, `syncBoardJobs`, `recordBoardRun`, `claimApiJob`, `linkApiJob`, `releaseApiJob` | `db` | `src/api-boards/` | Запросы домена. |
| `saveVacancy` | `db` | `src/vacancy/save-vacancy.ts` | Вакансия, места и пометка дубля; общая для всех источников. |
| `extract` | `extractor` | `src/extract.ts` | Поля вакансии моделью. |
| `locateVacancies` | `geo` | `src/locate.ts` | Места к справочнику. |

## API пакетов

### `@job-market/api-boards`

Функции принимают клиент базы первым аргументом, логгер импортируют сами. Сбой внешнего сервиса —
результат со статусом, `Error` значением — только сбой базы.

```ts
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
```

### `@job-market/db`, папка `src/api-boards`

```ts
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
```

### `@job-market/db`, папка `src/vacancy`

```ts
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
```

## Опрос доски

@diagram fetch.mmd

`syncBoardJobs` сверяет ответ со строками доски:

| Вакансия в ответе | Строка в `api_jobs` | Итог |
| --- | --- | --- |
| есть | нет | новая строка `pending` |
| есть | есть, `published_at` в ответе новее | текст, `raw` и `published_at` обновлены, статус `pending` |
| есть | есть, не новее | без изменений |
| есть | есть, `closed_at` заполнен | `closed_at = NULL`, дальше как по строкам выше |
| нет | есть, открыта | `closed_at = now` у строки и у её вакансии |

`syncBoardJobs` и `recordBoardRun` идут одной транзакцией. Курсор `published_after` — самая
поздняя `published_at` в ответе. Ошибка клиента — итог `failed`: строка `api_board_runs` с
ошибкой, `consecutive_failures + 1`, `next_run_at = now + min(interval_minutes · 2^n, 24 ч)`.

## Разбор вакансии

@diagram parse.mmd

- `claimApiJob` берёт строку одним запросом: `pending` или `processing` с `claimed_at` старше 15
  минут. Иначе `parseJob` возвращает `skipped`.
- `saveVacancy` и `linkApiJob` идут одной транзакцией. У строки с `vacancy_id` повторный разбор
  обновляет ту же вакансию.
- Компания вакансии — `api_boards.company_id`.
- `extract` или `locateVacancies` вернули `Error`: `releaseApiJob` с `pending` и повтор через 5,
  затем 10 минут; после третьей попытки — `failed`. Ключ повтора — `apiJobId:attempt`.

## Очереди и расписание

| Топик или крон | Тело | Маршрут | Параллельно | Повторы очереди |
| --- | --- | --- | --- | --- |
| крон `0 * * * *` | — | `GET /api/cron/api-boards` | 1 | — |
| `api-board-fetch` | `BoardFetchJob` | `POST /api/queues/api-board-fetch` | 20 | 3, через 60 с |
| `api-job-parse` | `JobParseJob` | `POST /api/queues/api-job-parse` | 5 | 3, через 60 с |
