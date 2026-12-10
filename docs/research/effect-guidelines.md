# Как организовывать код на Effect

Разбор для нашего проекта: что делать сервисом, что функцией, где проходят границы пакетов, как
собирать слои и рантаймы, как тестировать. Всё проверено на `effect@4.1.4` и коде `main` и PR 32.
В конце — что предлагаю поменять в правилах.

## Коротко

1. **В Effect три вида кода:** чистая функция, функция с зависимостью в `R` и сервис. Почти весь
   наш код — первые два вида. Сервис — исключение, у него должна быть причина.
2. **Сервис — это порт наружу** (подробно — в разделе «Что такое порт»). Сеть, модель, очередь, пул базы, кэш на процесс. Или то, что
   тесты вызывающего кода подменяют подделкой. «Нужно нескольким пайплайнам» — не причина: общую
   функцию просто импортируют.
3. **Пайплайн — функция, а не сервис.** `runBoardPipeline()` с `R = BoardFetcher | Db`. Тогда
   `provideService` в нём не нужен вовсе.
4. **`provideService` остаётся только в портах.** Метод сервиса выполняется позже, у того, кто его
   вызвал. Всё, что слой дал `make`, методу надо отдать вручную, иначе зависимость утечёт в его `R`.
5. **Собирает граф приложение.** Роут перечисляет слои своего рантайма, компилятор проверяет, что
   ничего не забыто. Рантаймы делят один `MemoMap`, иначе в одном процессе будет два пула базы.
6. **Транзакция общая для всех функций внутри.** Функции с `yield* Db` сами попадают в
   транзакцию, которую открыл вызывающий. `tx` аргументом не передаём.

## Три вида кода

| Вид | Как выглядит | Когда |
| --- | --- | --- |
| Чистая функция | обычная функция TypeScript | Нет ввода-вывода: решение, разбор, расчёт. |
| Функция с `R` | `Effect.fn` с `yield* Db` внутри | Запрос, шаг пайплайна, сам пайплайн. |
| Сервис | `Context.Service` + `layer` | Порт наружу или подмена в тестах. |

**Чистая функция** не знает про Effect. Получает данные, возвращает данные:

```ts
export function isChanged(stored: StoredRawJob, fetched: BoardJob): boolean {
  return stored.contentHash !== fetched.contentHash;
}
```

**Функция с `R`** берёт зависимость сама. Тип `R` показывает, что ей нужно:

```ts
export const listEnabledBoards = Effect.fn('listEnabledBoards')(function* () {
  const db = yield* Db;
  return yield* db.select().from(boards).where(eq(boards.enabled, true));
});
```

`listEnabledBoards()` имеет тип `Effect<Board[], DbError, Db>`. Третий параметр, `Db`, —
это и есть `R`: «чтобы меня запустить, дай мне `Db`». Подставляет `Db` тот, кто запускает:
рантайм роута или тест. Так устроена и сама библиотека: `HttpClient.get(url)` требует
`HttpClient`, `LanguageModel.generateText(...)` требует `LanguageModel`.

Функция с `R` зовёт другую функцию с `R`, и требования складываются сами:

```ts
export const countEnabledBoards = Effect.fn('countEnabledBoards')(function* () {
  const enabled = yield* listEnabledBoards();
  return enabled.length;
});
```

**Сервис** — следующий раздел.

## Что такое порт

Порт — сервис, через который наш код выходит из процесса: в сеть, к модели, в очередь. Код
пайплайна знает только интерфейс порта. Что за ним стоит, решает слой: в проде — настоящий HTTP,
в тесте — подделка. Как розетка: пайплайн включается в неё и не знает, что на другом конце.

У порта три части. **Интерфейс** — тег сервиса и тип его методов, **прод-реализация** — его
слой. В коде они живут в одном классе:

```ts
export class BoardFetcher extends Context.Service<
  BoardFetcher,
  {
    readonly fetchJobs: (
      board: Board,
    ) => Effect.Effect<readonly BoardJob[], BoardFetchError>;
  }
>()('@job-market/api-boards/BoardFetcher') {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const fetchJobs = Effect.fn('BoardFetcher.fetchJobs')(
        function* (board: Board) {
          if (board.provider === 'greenhouse')
            return yield* fetchGreenhouseJobs(board.url);
          return yield* fetchAshbyJobs(board.url);
        },
        Effect.provideService(HttpClient.HttpClient, client),
      );
      return BoardFetcher.of({ fetchJobs });
    }),
  ).pipe(Layer.provide(FetchHttpClient.layer));
}
```

В типе метода нет `R`: тот, кто зовёт `fetchJobs`, не знает, что внутри HTTP. Слой берёт
`HttpClient` один раз при сборке и отдаёт его функциям провайдеров. Слой ссылается на класс через
`this`: отдельная константа слоя рядом с классом упала бы при загрузке модуля, потому что класс и
константа ссылались бы друг на друга до объявления.

**Подделка** — в тесте, без сети. Отдаёт то, что нужно сценарию:

```ts
const fakeFetcher = BoardFetcher.of({
  fetchJobs: () => Effect.succeed([boardJob('1', 'Backend Engineer')]),
});
```

Пайплайн пишется один раз и работает с обеими реализациями:

```ts
const fetcher = yield* BoardFetcher;
const jobs = yield* fetcher.fetchJobs(board);
```

Порты у нас: `BoardFetcher` (сеть), `RawJobExtractor` (модель), `BoardFetchQueue` и
`JobParseQueue` (очереди), `Db` (база). Всё остальное — функции.

## Сервис или функция

Задай вопросы по порядку. Первое «да» — сервис.

| Вопрос | Пример у нас |
| --- | --- |
| Ходит наружу процесса? | `BoardFetcher` (сеть), `RawJobExtractor` (модель), очереди |
| Держит ресурс или состояние на процесс? | `Db` (пул), кэш дерева профессий, если он появится |
| Реализацию даёт приложение? | `BoardFetchQueue`, `JobParseQueue` |
| Тесты вызывающего кода подменяют его подделкой? | `BoardFetcher` в тестах пайплайна |

Все «нет» — функция. Не причины для сервиса:

- **Функцию зовут несколько пайплайнов.** Импорт решает это без тега и слоя.
- **Функций много.** Их группирует модуль (файл), а не сервис.
- **Хочется скрыть зависимость.** `R` — это документация, её не прячут.
- **Это главный шаг домена.** Пайплайн зовёт один роут, подменять его некому.

Переход функции в сервис дешёвый: тело переезжает в `make` почти без правок. Поэтому начинаем с
функции и переводим, когда появилась причина.

## Почему методу сервиса нужен `provideService`

Слой — это конструктор. `Layer.provide(Db.layer)` даёт `Db` конструктору `make`, и только ему.
Метод — это `Effect`, который выполнится позже, внутри того, кто его вызвал. Если тело метода
делает `yield* Db`, `Db` ищется в контексте вызывающего, а не слоя.

| Что пишем в методе | Что получается |
| --- | --- |
| Зовём функцию с `yield* Db`, ничего не подставляем | В типе метода `R = Db`. Без `Db` у вызывающего — `Service not found: Db` в рантайме. |
| `Effect.provideService(Db, db)` комбинатором метода | `R = never`, метод работает у любого вызывающего. |

Документация Effect требует, чтобы у методов сервиса не было требований («requirement leakage»):
иначе зависимости реализации становятся частью контракта. Значит, `provideService` — штатная плата
за то, что функция внутри сервиса берёт зависимость из контекста.

Как это выглядит в коде. Пусть сервис зовёт функцию `listEnabledBoards`, которая делает
`yield* Db`:

```ts
make: Effect.gen(function* () {
  const db = yield* Db;
  const run = Effect.fn('BoardPipeline.run')(function* () {
    return yield* listEnabledBoards();
  });
  return { run };
}),
```

`db` из `make` здесь никто не использует. `listEnabledBoards` ищет `Db` заново, когда `run`
запустят, и ищет у вызывающего. Тип `run` — `Effect<Board[], DbError, Db>`: `Db` утёк в метод.
Роут, у которого в рантайме только `BoardPipeline.layer`, падает с `Service not found: Db`.

Исправление — отдать методу то, что получил `make`:

```ts
const run = Effect.fn('BoardPipeline.run')(
  function* () {
    return yield* listEnabledBoards();
  },
  Effect.provideService(Db, db),
);
```

Теперь тип `run` — `Effect<Board[], DbError, never>`.

Если зависимостей несколько, их закрывает одна строка:

```ts
make: Effect.gen(function* () {
  const context = yield* Effect.context<Db | BoardFetcher>();
  const run = Effect.fn('BoardPipeline.run')(function* () {
    return yield* runBoardPipeline();
  }, Effect.provideContext(context));
  return { run };
}),
```

Проверено типами: `R` метода — `never`.

Платить эту строку стоит только в портах, как `BoardFetcher` выше. Пайплайн, который сделан
функцией, ничего не подставляет: следующий раздел.

## Пайплайн — функция

`BoardPipeline` сейчас — сервис с одним методом, его зовёт один роут, подменять его некому.
По вопросам выше это функция. Тогда `provideService` не нужен:

```ts
export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const fetcher = yield* BoardFetcher;
  const enabled = yield* listEnabledBoards();
  const saved = yield* Effect.forEach(
    enabled,
    Effect.fn('runBoard')(function* (board) {
      const jobs = yield* fetcher.fetchJobs(board);
      yield* upsertBoardRawJobs(board.id, jobs);
      return jobs.length;
    }),
  );
  return { boards: enabled.length, jobs: saved.reduce((sum, n) => sum + n, 0) };
});
```

`R` получается `BoardFetcher | Db` сам. Роут собирает эти слои:

```ts
import { BoardFetcher, runBoardPipeline } from '@job-market/api-boards';
import { Db } from '@job-market/database';
import { Effect, Layer } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';

const cronRuntime = runtimeFor(Layer.mergeAll(BoardFetcher.layer, Db.layer));

const runCron = runBoardPipeline().pipe(
  Effect.tap((run) => Effect.logInfo('API boards run finished', run)),
  Effect.tapCause((cause) => Effect.logError('API boards run failed', cause)),
  Effect.annotateLogs({ module: 'cron-api-boards' }),
);

export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request))
    return new Response('Unauthorized', { status: 401 });
  const run = await runEffect(cronRuntime, runCron);
  if (run instanceof Error)
    return new Response('API boards run failed', { status: 500 });
  return Response.json(run);
}
```

Забыть слой нельзя: `runEffect` требует, чтобы `R` эффекта входил в сервисы рантайма. Проверено:

```ts
const onlyDb = runtimeFor(Db.layer);
runEffect(onlyDb, runBoardPipeline());
```

```text
Type 'Db | BoardFetcher' is not assignable to type 'Db'.
```

Как такой пайплайн тестировать — в разделе «Тесты».

### Когда пайплайн всё же сервис

Фасад-сервис над пайплайном оправдан, если приложению не надо знать порты пакета: их больше трёх
или они меняются чаще, чем роуты. Тогда метод фасада подставляет контекст `make` одной строкой
`Effect.provideContext(context)`, а приложение ставит один `X.layer`. Сейчас у пайплайнов по одному
порту, поэтому фасад только добавляет код.

| | Функция | Фасад-сервис |
| --- | --- | --- |
| Код пайплайна | одна `Effect.fn` | тег, `make`, `layer`, подстановка контекста |
| Что знает роут | порты пакета | один `X.layer` |
| Тест | `provideService` подделки порта | `layerWithoutDependencies` + подделка |

## Зависимости: `R` или замыкание

- **Функция берёт зависимость из контекста:** `yield* Db`, `yield* BoardFetcher`. Аргументом
  клиенты и сервисы не передаём.
- **Сервис берёт зависимости в `make`** и держит их в замыкании. Методы их используют напрямую или
  подставляют в функции через `provideService` / `provideContext`.
- **Чистая функция получает данные,** а не клиентов.
- **Конфигурация — `Config` в слое,** секреты — `Config.Redacted`. Параметры вызова (`boardId`,
  лимит) — аргументы.

Так не пишем: клиент аргументом.

```ts
export const listEnabledBoards = Effect.fn('listEnabledBoards')(function* (
  db: Db['Service'],
) {
  return yield* db.select().from(boards).where(eq(boards.enabled, true));
});
```

Каждый вызывающий теперь должен где-то достать `db` и протащить его через все слои вызовов. Так
пишем: функция берёт `Db` сама, вызывающий о нём не думает.

```ts
export const listEnabledBoards = Effect.fn('listEnabledBoards')(function* () {
  const db = yield* Db;
  return yield* db.select().from(boards).where(eq(boards.enabled, true));
});
```

Аргументы — это данные вызова:

```ts
export const getBoard = Effect.fn('getBoard')(function* (boardId: string) {
  const db = yield* Db;
  const [board] = yield* db.select().from(boards).where(eq(boards.id, boardId));
  return board;
});
```

Конфигурация читается в слое через `Config`, а не из `process.env`:

```ts
const pgLayer = PgClient.layerConfig({ url: Config.Redacted('DATABASE_URL') });
```

## Слои и рантаймы

- **Слой порта ставит то, что нужно ему:** `BoardFetcher.layer` ставит `FetchHttpClient.layer`,
  слой экстрактора — клиент модели. Реализацию очередей ставит приложение.
- **`Db.layer` ставит рантайм точки входа,** если её функциям нужен `Db`. Слой порта, которому
  тоже нужен `Db`, может поставить его сам: одна и та же ссылка `Db.layer` строится в рантайме один
  раз.
- **Рантайм — у каждой точки входа свой,** константа модуля: `runtimeFor(Layer.mergeAll(...))`.
  Слои строятся при первом запуске, а не при импорте.
- **Рантаймы делят один `MemoMap`.** Vercel собирает совместимые роуты Next.js в одну функцию, и
  один процесс обслуживает и гео-страницы, и крон. Без общего `MemoMap` каждый рантайм поднимает свой
  пул базы. Проверено: два `ManagedRuntime` с одним слоем строят его дважды, с общим `MemoMap` —
  один раз.

```ts
const memoMap = Layer.makeMemoMapUnsafe();

export function runtimeFor<R, E>(layer: Layer.Layer<R, E>) {
  return ManagedRuntime.make(Layer.merge(layer, PinoLoggerLayer), { memoMap });
}
```

- **`Effect.provide(слой)` в коде пакета не пишем.** Слой строится заново при каждом вызове, а граф
  размазывается по коду. Подставляет слои только край: рантайм, тест, скрипт.

## Транзакции

`db.transaction` в `drizzle-orm/effect-postgres` открывает транзакцию через
`PgClient.withTransaction`: соединение транзакции живёт в контексте файбера. Любой запрос внутри,
даже через общий `db`, а не через `tx`, идёт в ту же транзакцию. Проверено на Postgres: две
функции с `yield* Db` внутри упавшей транзакции откатились, внутри удачной — записались.

```ts
yield* db.transaction(() =>
  Effect.gen(function* () {
    const pending = yield* applyBoardJobsDiff(boardId, diff);
    yield* closeVacancies(diff.closedVacancyIds);
    yield* recordBoardRun(boardId, run);
  }),
);
```

- **Транзакцию открывает тот, кто решает, что шаги атомарны** — пайплайн. Запросы о транзакции не
  знают и `tx` не принимают.
- **Функции другого пакета тоже попадают в транзакцию.** `closeVacancies` из
  `@job-market/vacancies` — обычная функция с `yield* Db`.

## Наши кейсы

| Что | Вид | Почему |
| --- | --- | --- |
| `Db` | сервис | Пул соединений — ресурс на процесс. |
| `BoardFetcher` | сервис, внутренний порт | Сеть; тесты пайплайна подменяют его. |
| `fetchGreenhouseJobs`, `fetchAshbyJobs` | функции, `R = HttpClient` | Один вызывающий — `BoardFetcher`. |
| `BoardPipeline` | функция `runBoardPipeline` | Один роут, порт один, подменять некому. |
| `BoardScheduler` | функция `scheduleDueBoards` | Запрос и отправка в очередь, оба уже порты. |
| `JobPipeline` | функции `parseRawJob`, `failRawJob` | Как `BoardPipeline`. |
| `RawJobExtractor` | сервис, внутренний порт | Модель; тесты `parseRawJob` подменяют его. |
| `VacancyStore` | функции `saveVacancy`, `closeVacancies` | Только база; тесты идут на тестовой базе. |
| `VacancyLocator` | функция `locateVacancyPlaces` | Только база и `resolvePlaces` из `@job-market/geo`. |
| `OccupationCatalog` | функции `loadOccupationTree`, `resolveOccupation` | Только база. Сервис — когда понадобится кэш дерева. |
| `BoardFetchQueue`, `JobParseQueue` | сервисы без слоя | Порт, реализацию даёт приложение. |
| Логгер | не наш сервис | `Effect.log*`, логгер ставит `runtimeFor` (issue #34). |
| Запросы гео-страниц | функции в `apps/web` | Нужны только странице. |
| Роуты крона и очередей | тонкий край | Доступ, разбор тела, один вызов, ответ. |

### `BoardFetcher` и функции провайдеров

Сервис — потому что сеть и потому что тест пайплайна хочет отдать готовые `BoardJob[]`, а не
поднимать фальшивый HTTP. Функции провайдеров сервисами не становятся: новый провайдер — новая
функция и ветка в `fetchJobs`. Их тесты подменяют `HttpClient` снятым ответом (`fixtures/`).

### `BoardPipeline`, `BoardScheduler`, `JobPipeline`

Функции. Их `R` — список портов и `Db`:

| Функция | `R` |
| --- | --- |
| `scheduleDueBoards()` | `BoardFetchQueue \| Db` |
| `fetchBoard(boardId)` | `BoardFetcher \| JobParseQueue \| Db` |
| `parseRawJob(job, deliveryCount)` | `RawJobExtractor \| Db` |
| `failRawJob(job, error, deliveryCount)` | `Db` |

Пакет экспортирует эти функции, порты для сборки (`BoardFetcher`, `RawJobExtractor`), теги очередей
со схемами сообщений, ошибки и типы:

```ts
export { runBoardPipeline } from './board-pipeline.ts';
export { BoardFetcher } from './board-fetcher.ts';
export { BoardFetchError } from './board-job.ts';
export type { BoardPipelineRun } from './board-pipeline.ts';
```

Набросок `parseRawJob` — шаги 5–7 подряд, транзакция вокруг записи:

```ts
export const parseRawJob = Effect.fn('parseRawJob')(function* (job: JobParseJob) {
  const rawJob = yield* loadRawJob(job.rawJobId);
  if (rawJob === undefined || rawJob.contentHash !== job.contentHash)
    return { status: 'skipped' } as const;

  const extractor = yield* RawJobExtractor;
  const fields = yield* extractor.extract(rawJob);
  const places = yield* locateVacancyPlaces(fields.places);

  const db = yield* Db;
  const saved = yield* db.transaction(() =>
    Effect.gen(function* () {
      const vacancy = yield* saveVacancy(toVacancyDraft(rawJob, fields, places));
      yield* linkRawJob(rawJob.id, vacancy.vacancyId);
      return vacancy;
    }),
  );
  return { status: 'done', vacancyId: saved.vacancyId } as const;
});
```

`R` у неё — `RawJobExtractor | Db`, хотя она зовёт функции двух пакетов. Роут очереди разбора
собирает `runtimeFor(Layer.mergeAll(RawJobExtractor.layer, QueuesLive, Db.layer))`.

### `RawJobExtractor`

Сервис: модель — внешняя зависимость, а тест разбора должен отдать готовые `VacancyFields` без
модели. Дерево профессий он читает функцией `loadOccupationTree`, поэтому методу нужны и модель, и
база — их закрывает `provideContext`:

```ts
const rawJobExtractorLayer = Layer.effect(
  RawJobExtractor,
  Effect.gen(function* () {
    const context = yield* Effect.context<LanguageModel.LanguageModel | Db>();
    const extract = Effect.fn('RawJobExtractor.extract')(
      function* (rawJob: ClaimedRawJob) {
        const tree = yield* loadOccupationTree();
        const response = yield* LanguageModel.generateObject({
          prompt: extractionPrompt(rawJob, tree),
          schema: VacancyFields,
        });
        return response.value;
      },
      (effect, rawJob) =>
        Effect.mapError(effect, (cause) => new ExtractionError({ rawJobId: rawJob.id, cause })),
      Effect.provideContext(context),
    );
    return RawJobExtractor.of({ extract });
  }),
);
```

Подделка в тесте `parseRawJob` отдаёт готовые поля без модели:

```ts
const fakeExtractor = RawJobExtractor.of({
  extract: () => Effect.succeed(backendVacancyFields),
});
```

### `@job-market/vacancies`: `VacancyStore`, `VacancyLocator`, `OccupationCatalog`

Функции. Внешней зависимости нет, только база; тесты пайплайнов идут на тестовой базе, подделка не
нужна. То, что их зовут все пайплайны, — просто импорт. Транзакция пайплайна их накрывает сама.

```ts
export const closeVacancies = Effect.fn('closeVacancies')(function* (
  vacancyIds: readonly string[],
) {
  if (vacancyIds.length === 0) return;
  const db = yield* Db;
  yield* db
    .update(vacancies)
    .set({ closedAt: sql`now()` })
    .where(inArray(vacancies.id, vacancyIds));
});
```

Пайплайн досок зовёт её как свою: `yield* closeVacancies(diff.closedVacancyIds)`. Пайплайн
Telegram позже — так же. Сервис для этого не нужен.
`OccupationCatalog` становится сервисом, если дерево профессий захотим держать в памяти процесса:
кэш — состояние, ему нужен слой.

### Очереди

Теги с интерфейсом `enqueue` в пакете пайплайна, реализация `QueuesLive` в `apps/web` (Vercel
Queues). У тега в пакете нет слоя:

```ts
export class JobParseQueue extends Context.Service<
  JobParseQueue,
  {
    readonly enqueue: (
      jobs: readonly JobParseJob[],
    ) => Effect.Effect<void, EnqueueError>;
  }
>()('@job-market/api-boards/JobParseQueue') {}
```

Реализацию даёт приложение:

```ts
export const QueuesLive = Layer.succeed(
  JobParseQueue,
  JobParseQueue.of({
    enqueue: (jobs) =>
      Effect.tryPromise({
        try: () => Promise.all(jobs.map((job) => send('api-job-parse', job))),
        catch: (cause) => new EnqueueError({ cause }),
      }),
  }),
);
```

Тест складывает сообщения в массив и проверяет, что ушло:

```ts
const sent: JobParseJob[] = [];
const fakeQueue = JobParseQueue.of({
  enqueue: (jobs) => Effect.sync(() => void sent.push(...jobs)),
});
```

### Логгер

Логгер Effect — встроенная ссылка контекста, не наш сервис. Код пишет `Effect.log*` и
`Effect.annotateLogs`, логгер ставит `runtimeFor` один раз (issue #34). Логгер аргументом не
передаётся.

```ts
export const runBoardPipeline = Effect.fn('runBoardPipeline')(
  function* () {
    const enabled = yield* listEnabledBoards();
    yield* Effect.logInfo('Polling boards', { boards: enabled.length });
  },
  Effect.annotateLogs({ module: 'api-boards' }),
);
```

### Гео-страницы и роуты

- **Запросы страницы — функции рядом со страницей** (`geo-data.ts`), запуск через свой рантайм.
- **Роут — тонкий край:** проверяет доступ, разбирает тело `Schema`, зовёт одну функцию пакета,
  переводит итог в HTTP-ответ и пишет лог. Логики пайплайна в роуте нет.

## Тесты

| Что тестируем | Как |
| --- | --- |
| Чистая функция | Прямой вызов, без Effect. |
| Запрос к базе | Тестовая база пакета (`.env.test`), `Effect.provide(Db.layer)`. |
| Функция провайдера | Подделка `HttpClient` со снятым ответом. |
| Пайплайн | Тестовая база + подделки портов через `Effect.provideService`. |
| Порт | Его `layerWithoutDependencies` с подделкой его зависимости. |

```ts
const fakeFetcher = BoardFetcher.of({
  fetchJobs: (board) => Effect.succeed(jobsByUrl.get(board.url) ?? []),
});

await Effect.runPromise(
  runBoardPipeline().pipe(
    Effect.provideService(BoardFetcher, fakeFetcher),
    Effect.provide(Db.layer),
  ),
);
```

- **Подделываем только порты.** Функции с `R = Db` не подделываем: для них есть тестовая база.
- **Подделки живут в тестах** или в `*.test-utils.ts` пакета, из `src` не экспортируются.
- **Тест может идти в откатываемой транзакции.** Раз транзакция общая для всех функций внутри,
  тест оборачивает код в `db.transaction` и падает в конце (`inRolledBackTransaction` в
  `@job-market/geo`) — чистить таблицы не нужно. Транзакция самого кода внутри становится
  вложенной и откатывается вместе с внешней: проверено на Postgres.

## Ошибки

- **`Schema.TaggedError` с исходной ошибкой в `cause: Schema.Defect()`.** В `effect@4.1.4` класс
  называется так.
- **Своя ошибка — только на границе со своим смыслом.** `BoardFetchError` (доску не прочитали
  целиком), `ExtractionError` (модель не дала поля). Сбой запроса к базе — `DbError`
  (`SqlError | EffectDrizzleQueryError`) как есть. `GeoError` из плана сервисов смысла не добавляет:
  сбой гео-запроса — тот же `DbError`.
- **Ожидаемый исход — значение, а не ошибка.** Сбой опроса доски в полном пайплайне — `status:
  'failed'` с паузой, потому что пайплайн его обработал.

Своя ошибка и место, где она рождается:

```ts
export class BoardFetchError extends Schema.TaggedError<BoardFetchError>()(
  'BoardFetchError',
  { provider: BoardProvider, url: Schema.String, cause: Schema.Defect() },
) {}

client.get(jobsUrl).pipe(
  Effect.flatMap((response) => response.json),
  Effect.mapError((cause) => new BoardFetchError({ provider: 'greenhouse', url, cause })),
);
```

Пайплайн превращает ожидаемую ошибку в итог, и в канале ошибок её больше нет:

```ts
const outcome = yield* fetcher.fetchJobs(board).pipe(
  Effect.map((jobs) => ({ status: 'done', jobs }) as const),
  Effect.catchTag('BoardFetchError', (error) =>
    Effect.as(Effect.logWarning('Board fetch failed', error), { status: 'failed' } as const),
  ),
);
```
- **Пишет в лог тот, кто решает, что делать с ошибкой** — обычно роут. Функция, вернувшая ошибку,
  её не логирует.

## Границы пакетов и модулей

| Пакет | Тег | Что в нём |
| --- | --- | --- |
| `@job-market/database` | `domain` | Таблицы, миграции, `Db`. Запросов предметной области нет. |
| `@job-market/geo` | `domain` | Справочник мест: правила и функции поиска. |
| `@job-market/vacancies` | `domain` | Контракт вакансии и функции над её таблицами. |
| `@job-market/api-boards` | `pipeline` | Пайплайн досок: функции, порты, запросы к своим таблицам. |
| `apps/web` | `app` | Роуты, рантаймы, реализация очередей, запросы страниц. |

- **Пайплайны не знают друг о друге.** Общее идёт в доменный пакет, а не в соседний пайплайн.
- **Запрос живёт в пакете, который владеет смыслом таблицы,** а не в `@job-market/database`:
  `listEnabledBoards` — в `api-boards`, `saveVacancy` — в `vacancies`.
- **Приложение — единственное место сборки графа.** Пакеты слоёв друг другу не подставляют, кроме
  внешней зависимости своего порта.
- **Модуль — файл на шаг или понятие:** `board-fetcher.ts`, `greenhouse.ts`, `raw-job-queries.ts`.
  `index.ts` экспортирует только то, что зовёт приложение: точки входа, порты для сборки, теги
  очередей и схемы сообщений, ошибки, типы.
- **Тег `orchestration` сейчас не нужен:** пайплайны независимы, соединяет их только база.

## Антипаттерны

Сервис без причины — обёртка над одной функцией:

```ts
export class BoardQueries extends Context.Service<BoardQueries>()('…/BoardQueries', {
  make: Effect.gen(function* () {
    const db = yield* Db;
    const listEnabled = Effect.fn('BoardQueries.listEnabled')(function* () {
      return yield* db.select().from(boards).where(eq(boards.enabled, true));
    });
    return { listEnabled };
  }),
}) {}
```

Тег, слой и интерфейс ради одного запроса, который никто не подменяет. Хватает функции
`listEnabledBoards` из раздела «Три вида кода».

Слой внутри пакета:

```ts
export const fetchBoard = Effect.fn('fetchBoard')(function* (board: Board) {
  const fetcher = yield* BoardFetcher;
  return yield* fetcher.fetchJobs(board);
}, Effect.provide(BoardFetcher.layer));
```

Слой строится заново на каждый вызов, а тест уже не подставит подделку. Слои подставляет только
край.

Ошибка, проглоченная молча:

```ts
const jobs = yield* fetcher.fetchJobs(board).pipe(
  Effect.catch(() => Effect.succeed([])),
);
```

Пустой список вместо сбоя — и сверка закроет все вакансии доски. Ошибку либо пропускаем дальше,
либо превращаем в итог с логом, как в разделе «Ошибки».

Остальное списком:

- **Сервис без причины:** обёртка над одной функцией, репозиторий над двумя запросами, фасад с одним
  методом, который зовёт одну функцию.
- **Метод сервиса с `R ≠ never`.** Зависимость реализации утекает в контракт.
- **Клиент или `tx` аргументом функции.** Зависимость берётся из контекста.
- **Фабрика `make*`, которая берёт зависимости и возвращает набор функций.**
- **`Effect.provide(слой)` внутри пакета или на каждый вызов.** Слой строится заново.
- **Рантаймы без общего `MemoMap`.** Второй пул базы в том же процессе.
- **`run*` внутри пакета.** Запуск — только на краю.
- **Своя ошибка поверх чужой без нового смысла.**
- **`Effect.catch` или `Effect.ignore` без лога и правила.**
- **Логика в роуте.** Её не протестировать без HTTP, и её нет у других точек входа.

## Что говорят источники

- **Документация Effect советует сервисы «по умолчанию»** (`LLMS.md` в effect-smol: «Prefer using
  services to encapsulate behaviour»). Но та же библиотека сама даёт функции с `R`
  (`HttpClient.get`, `LanguageModel.generateText`). Мы следуем второму: при одном вызывающем
  сервис добавляет тег, интерфейс, слой и подстановку, а выгоды не даёт.
- **Методы без требований** — прямое правило документации Effect v4 («Managing Services»:
  зависимости реализации не выставляют в интерфейсе сервиса, их решает слой).
- **Граф собирается один раз на краю** — Effect Solutions («provide the full graph once at the
  entry point»), t3code («compose a shared resource once in an application-owned layer»).
- **Общий `MemoMap` для нескольких `ManagedRuntime`** — пример `ManagedRuntime` в ai-docs
  effect-smol: без него мемоизация между рантаймами не работает.
- **t3code делает каждую возможность методом сервиса,** потому что её зовут WebSocket, MCP, CLI и
  расписание. У нас у каждого пайплайна одна точка входа, поэтому нам эта причина не подходит.
- **Vercel собирает совместимые роуты Next.js в общие функции** — поэтому «каждая функция — свой
  процесс» неверно, и рантаймам нужен общий `MemoMap`.

Ссылки:

- [effect-smol `LLMS.md`](https://github.com/Effect-TS/effect-smol/blob/main/LLMS.md)
- [ai-docs: сервисы и слои](https://github.com/Effect-TS/effect-smol/tree/main/ai-docs/src/01_effect/03_services)
- [ai-docs: `ManagedRuntime`](https://github.com/Effect-TS/effect-smol/blob/main/ai-docs/src/04_integration/10_managed-runtime.ts)
- [ai-docs: тесты с слоями](https://github.com/Effect-TS/effect-smol/blob/main/ai-docs/src/09_testing/20_layer-tests.ts)
- [Effect v4: Managing Services](https://effect.website/docs/v4/requirements-management/services)
- [Effect Solutions: Services and Layers](https://effect-solutions.pages.dev/services-and-layers/)
- [t3code: Effect services](https://github.com/pingdotgg/t3code/blob/main/docs/internals/02_effect-services.md)
- [Vercel: Bundling Vercel Functions](https://vercel.com/docs/functions/configuring-functions/advanced-configuration)

## Что предлагаю поменять в правилах

Корневой `AGENTS.md`, раздел «Effect». Заменить правило «Сервис (тег и слой) заводим только по
причине» на:

> - **Сервис — порт наружу, всё остальное — функции.** Сервис заводим, если код ходит наружу
>   процесса (сеть, модель, очередь), держит ресурс или состояние на процесс (пул, кэш), его
>   реализацию даёт приложение или тесты вызывающего кода подменяют его подделкой. То, что функцию
>   зовут несколько пайплайнов, — не причина: общую функцию импортируют. Начинаем с функции,
>   переводим в сервис, когда появилась причина.

Добавить:

> - **Точка входа пакета — функция `Effect.fn`, а не сервис.** Её `R` — порты и `Db`, которые
>   собирает рантайм роута: `runtimeFor(Layer.mergeAll(BoardFetcher.layer, Db.layer))`. Фасад-сервис
>   над пайплайном — только когда приложению не надо знать порты пакета.

Заменить правило «Методы сервиса имеют `R = never`» на:

> - **Методы сервиса имеют `R = never`.** Слой даёт зависимости только `make`, а метод выполняется
>   у вызывающего. Поэтому сервис, чьи методы зовут функции с `yield* X`, подставляет `X` из
>   `make` комбинатором метода: `Effect.provideService(X, x)` для одной зависимости,
>   `Effect.provideContext(context)` с `const context = yield* Effect.context<A | B>()` для
>   нескольких.

Заменить правило про `layer` сервиса на:

> - **Слой порта готов к запуску:** ставит свою внешнюю зависимость (HTTP-клиент, модель).
>   `Db.layer` ставит рантайм точки входа; слой, которому нужен `Db`, может поставить его и сам —
>   одна ссылка строится один раз. Сервис, чью реализацию даёт приложение (очереди), слоя в пакете
>   не имеет.

Заменить причину в правиле «У каждой точки входа свой рантайм» и добавить `MemoMap`:

> - **У каждой точки входа свой рантайм, все рантаймы делят один `MemoMap`.** Рантайм —
>   константа модуля из `runtimeFor` (`apps/web/src/runtime.ts`), в нём только слои этой точки
>   входа. Vercel собирает совместимые роуты в одну функцию, поэтому `runtimeFor` передаёт
>   `ManagedRuntime.make` общий `Layer.makeMemoMapUnsafe()`: иначе каждый рантайм в процессе
>   поднимет свой пул базы.

Добавить:

> - **Транзакцию открывает тот, кто решает, что шаги атомарны,** через `db.transaction(() => ...)`.
>   Все функции с `yield* Db` внутри идут в эту транзакцию сами: соединение транзакции живёт в
>   контексте файбера. `tx` аргументом не передаём.
> - **`Effect.provide(слой)` — только на краю:** рантайм, тест, скрипт. В коде пакета слой
>   строился бы заново на каждый вызов.

`docs/architecture/api-boards-services/README.md`:

- «Наружу из пакета видны только сервисы и их слои» → «Наружу из пакета видны точки входа
  (функции), порты для сборки, теги очередей, ошибки и типы».
- `BoardScheduler`, `BoardPipeline`, `JobPipeline` → функции `scheduleDueBoards`, `fetchBoard`,
  `parseRawJob`, `failRawJob`.
- `VacancyStore`, `VacancyLocator`, `OccupationCatalog` → функции `saveVacancy`, `closeVacancies`,
  `locateVacancyPlaces`, `loadOccupationTree`, `resolveOccupation`.
- `GeoError` убрать: сбой гео-запроса — `DbError`.

PR 32: `BoardPipeline` → функция `runBoardPipeline`, роут собирает
`Layer.mergeAll(BoardFetcher.layer, Db.layer)`, `runtimeFor` получает общий `MemoMap`.
