# AGENTS.md

Правила кода для всего репозитория. То, что верно только для одного пакета, лежит в `AGENTS.md` этого пакета. Каждое правило — одна фраза, причина и, где нужно, пример «не так / так».

## Перед коммитом

- **`pnpm check`** — формат, линтер, типы с диагностиками Effect, направление зависимостей между пакетами, неиспользуемый код (knip), запрещённые шаблоны Effect (ast-grep) и сверку `docs/architecture` с кодом (`pnpm docs:check`). Ошибку чини, а не отключай.
- **`pnpm test`** — тесты. Тестам на базе нужна тестовая база: `pnpm db:up && pnpm db:migrate:test` из корня.
- **Поменял схему базы — `pnpm db:generate`.**
- **Поменял схему базы или зависимости пакетов — `pnpm docs:generate`:** `docs/architecture/database.md` и карта пакетов в `map.md` собираются из кода, а `pnpm check` падает, если они разошлись.
- **Пакет может зависеть только от пакетов ниже себя:** `tooling` ← `infra` ← `domain` ← `pipeline` ← `orchestration` ← `app` (`apps/web`). Тег пакета — в его `turbo.json`.

## Задача

- **Делай только то, что написано в задаче.** Кажется, что нужен ещё случай (повтор, проверка, лог, обработка ошибки)? Не делай его, а сделай самый простой вариант и запиши в описании PR в «Открытые вопросы»: вопрос и что ты выбрал. Поведение, которого нет в задаче, никто не утверждал.
- **Сигнатуры и код в issue — набросок.** Код пишется по этому файлу. Набросок расходится с правилами — прав этот файл, а отступление назови в описании PR.
- **Процесс — в инструкциях `.claude/skills/`:** открыть PR — `open-pr`, ответить на ревью — `answer-review`, завести issue — `create-issue`, создать пакет — `new-package`.

## Код

- **В коде нет комментариев** — ни `//`, ни `/** */`. Что делает код, говорят имена функций, типов и переменных. Почему так сделано (правило предметной области, эджкейс) — в `AGENTS.md` пакета, замысел будущей работы — в issue. Исключение — директивы инструментов: `// oxlint-disable-next-line <правило> -- <причина>`.
- **Правишь файл со старыми комментариями — удали их все.** Если комментарий хранит знание, которого больше нигде нет, сначала перенеси его в `AGENTS.md` пакета или в имя.
- **Одинаковый код — одна функция.** Нашёл рядом почти такой же код — вызови его или вынеси общее: две копии разойдутся при первой правке.
- **Правила для агентов пишутся только в `AGENTS.md`; `CLAUDE.md` в репозитории не создаём никогда.** Claude Code сам читает `AGENTS.md` корня и каталога, где работает, но только пока нигде выше нет `CLAUDE.md`: один такой файл отключает все вложенные `AGENTS.md`.
- **Поменял поведение фичи — в том же изменении поправь её страницу в `docs/architecture/features`:** сценарий, данные, правила, список файлов. Новая страница, роут или крон — новая страница фичи. Форма страницы — [`docs/architecture/AGENTS.md`](docs/architecture/AGENTS.md).
- **`AGENTS.md` пакета — только правила, причины и ловушки, которых не видно из кода; пересказа кода там нет.** Поменялось правило пакета — поправь его `AGENTS.md` в том же изменении; поменялся только код — документ не трогай. Как писать — [`docs/agents-workflow/package-agents-template.md`](docs/agents-workflow/package-agents-template.md).

## Effect

Версия — `effect@4.1.4`. API сверяй с `node_modules/effect` пакета, а не с памятью: API третьей версии здесь нет.

### Что чем делать

| Нужно | Пиши | Не пиши |
| --- | --- | --- |
| функция с эффектом | `Effect.fn('имя')(function* (...) { ... })` | функцию, которая возвращает `Effect.gen` |
| настройка, секрет | `Config`, секрет — `Config.Redacted` | `process.env` |
| текущее время | `Clock`, `DateTime` | `Date.now()`, `new Date()` — ломают `TestClock` |
| повтор, таймаут | `Schedule`, `Effect.timeout` | `setTimeout` |
| несколько эффектов сразу | `Effect.forEach` / `Effect.all` с явным `concurrency` | `Promise.all`; без `concurrency` они идут по одному |
| разбор внешних данных | `Schema` | zod, ручные проверки |
| своя ошибка | `Schema.TaggedError`, исходная ошибка — в `cause: Schema.Defect()` | общий базовый класс ошибок |
| ожидаемый сбой чистой функции | `Result` из `effect` (в Effect-коде его разворачивает `Effect.fromResult`) или `undefined`, если причина не нужна | `Error \| T` |
| подделка сервиса в тесте | `Layer.succeed(X, X.of({ ... }))` или `Effect.provideService` в самом тесте | экспорт подделок из пакета (`./test-utils`, статические методы) |

Чистую синхронную функцию и скрипт сборки на Effect не переводим: проще они от этого не станут.

### Зависимости и сервисы

**Функция сама берёт зависимость из контекста.** Клиент или сервис не передаётся аргументом и не прячется в фабрику `make*`, которая возвращает набор функций. Запросы к базе — обычные функции рядом с тем, кто их зовёт, без репозиториев.

Не так:

```ts
const loadBoards = Effect.fn('loadBoards')(function* (db: Database) {
  return yield* db.select().from(boards);
});
```

Так:

```ts
const loadBoards = Effect.fn('loadBoards')(function* () {
  const db = yield* Db;
  return yield* db.select().from(boards);
});
```

**Сервис (тег и слой) заводим только для того, что ходит наружу или держит ресурс:** база (`Db`), сеть (`BoardFetcher`), модель, очередь. Его подменяют подделкой в тесте. Всё остальное — функции.

**Сервис берёт свои зависимости в `make`, а его методы их не требуют.** Так тот, кто зовёт метод, не знает, что внутри HTTP-клиент:

```ts
export class BoardFetcher extends Context.Service<BoardFetcher>()('@job-market/api-boards/BoardFetcher', {
  make: Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const fetchJobs = Effect.fn('BoardFetcher.fetchJobs')(
      function* (board: Board) { ... },
      Effect.provideService(HttpClient.HttpClient, client),
    );
    return { fetchJobs };
  }),
}) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);
  static readonly layer = this.layerWithoutDependencies.pipe(Layer.provide(FetchHttpClient.layer));
}
```

Сервис без `make` объявляется так: `Context.Service<Self, Shape>()('@job-market/<пакет>/<Имя>')`. `layer` готов к запуску: продакшен-зависимости он ставит сам. `layerWithoutDependencies` заводи, только если кто-то подставляет зависимости сам (тест, eval). Сервис, реализацию которого даёт приложение (очереди), слоя в пакете не имеет.

### Запуск

**Эффект запускает только `runEffect` из `apps/web/src/runtime.ts`, и он же пишет в лог итог и сбой запуска.** Точка входа (роут, крон, страница, скрипт) — обычная `Effect.fn`, не сервис; она отдаётся в `runEffect` вместе с именем для лога, а `runEffect` возвращает странице или роуту `Promise<Error | A>`. Сценарий из нескольких шагов — это одна `Effect.fn`, которая зовёт шаги подряд. `Effect.run*`, `Effect.exit` и `Exit.*` вне `runtime.ts`, скриптов и тестов запрещает линтер.

Не так — своя обёртка ради лога:

```ts
const runAndLogBoardPipeline = Effect.fn('runAndLogBoardPipeline')(function* () {
  const exit = yield* Effect.exit(runBoardPipeline());
  if (Exit.isFailure(exit)) {
    yield* Effect.logError('API boards run failed', exit.cause);
    return yield* exit;
  }
  yield* Effect.logInfo('API boards run finished');
  return exit.value;
});
```

Так:

```ts
const cronRuntime = runtimeFor(Layer.mergeAll(BoardFetcher.layer, Db.layer));

const run = await runEffect(cronRuntime, runBoardPipeline(), {
  module: 'cron-api-boards',
  name: 'API boards run',
  summary: ({ boards, fetched, inserted }) => ({ boards, fetched, inserted }),
});
```

Рантайм — константа модуля точки входа, в нём слои всего, что нужно её функции; забытый слой ловит компилятор. Что именно пишет `runEffect` — `apps/web/AGENTS.md`.

### Линейный код

**Шаги идут друг за другом через `yield*`.** Результат шага — переменная, любой следующий шаг её берёт.

Не так — `flatMap` внутри `flatMap`, чтобы последний шаг увидел и строку, и ответ модели:

```ts
return yield* loadRawJob(rawJobId).pipe(
  Effect.flatMap((rawJob) =>
    extractor.extract(rawJob).pipe(Effect.flatMap((answer) => saveVacancyAndLinkRawJob(rawJob, answer))),
  ),
);
```

Так:

```ts
const rawJob = yield* loadRawJob(rawJobId);
const answer = yield* extractor.extract(rawJob);
return yield* saveVacancyAndLinkRawJob(rawJob, answer);
```

**Плоский `pipe` — можно,** если каждый шаг берёт только результат предыдущего: `client.get(url).pipe(Effect.flatMap(...), Effect.map(...), Effect.timeout(...))`. Вложенный `flatMap`/`andThen` ловит `pnpm check`.

**Ошибки обрабатывай в теле функции, а не вторым аргументом `Effect.fn`.** Вторым аргументом можно передать только то, что не смотрит на аргументы функции: `Effect.timeout(...)`, `Effect.annotateLogs(...)`, `Effect.provideService(...)`.

Не так:

```ts
const parseRawJob = Effect.fn('parseRawJob')(
  function* (rawJob: ClaimedRawJob) { ... },
  (effect, rawJob) => effect.pipe(Effect.catchTag('AiError', (error) => markRawJobFailed(rawJob.id, error))),
);
```

Так — `catchTag` внутри, рядом с шагом, который падает (пример в «Ошибках»).

### Ошибки

**Чужую ошибку пробрасывай как есть.** `SqlError`, `AiError`, `HttpClientError` не заворачивай в свою, если своя ничего не добавляет, кроме данных, которые у вызывающего уже есть.

Не так — `ExtractionError` только переносит `rawJobId`, а `parseRawJob` и так его знает:

```ts
const answer = yield* extractor
  .extract(rawJob)
  .pipe(Effect.mapError((cause) => new ExtractionError({ rawJobId: rawJob.id, cause })));
```

Так:

```ts
const answer = yield* extractor.extract(rawJob);
```

**Свою ошибку заводи, только если кто-то будет ловить её отдельно от других.** Проверка: будет ли `catchTag('ТвояОшибка', …)` или решение по ней. `RawJobAlreadyParsed` ловят, чтобы пропустить строку: это не сбой, а «уже сделано». `BoardFetchError` значит «доску не прочитали целиком», какой бы ни была причина. Бросай так: `return yield* new RawJobAlreadyParsed({ rawJobId })`.

**Ловишь одну ошибку — `catchTag`:**

```ts
return yield* saveVacancyAndLinkRawJob(rawJob, answer).pipe(
  Effect.as<RawJobOutcome>('done'),
  Effect.catchTag('RawJobAlreadyParsed', () => Effect.succeed<RawJobOutcome>('skipped')),
);
```

**`Effect.result` + `if` — только когда решение зависит от того, что внутри ошибки.** Например, одни причины касаются только этой строки, а остальные должны остановить запуск. Какие причины — чистая функция:

```ts
const answer = yield* Effect.result(extractor.extract(rawJob));
if (Result.isFailure(answer)) {
  if (failsOnlyThisRawJob(answer.failure)) return yield* markRawJobFailed(rawJob.id, answer.failure);
  return yield* answer.failure;
}
```

Не ставь `Effect.result` на каждый шаг «на всякий случай» и не пиши его вместо `catchTag` ради одного тега.

**Ошибку, которую никто не может обработать, превращай в дефект (`Effect.orDie`) только при сломанном инварианте** — когда так не может быть, если код верен. Всё, что может случиться в работе (нет сети, нет строки), остаётся в канале ошибок.

**Не глотай ошибку молча.** `Effect.catch(() => Effect.succeed(...))` и `Effect.ignore` — только с записью в лог или с правилом в `AGENTS.md` пакета, почему её можно пропустить.

### Когда выносить функцию

**Сценарий показывает все свои шаги в одном месте.** Читатель понимает, что делает `parseRawJob`, не открывая другие функции.

**Выноси шаг в функцию, если это:**
- запрос к базе или вызов сети (`markRawJobFailed`, `loadRawJob`) — он лежит рядом с остальными запросами к этой таблице;
- чистый расчёт или правило (`failsOnlyThisRawJob`, `vacancyDraftOf`) — его удобно проверить тестом;
- код, который нужен в нескольких местах.

**Не выноси функцию, которая только зовёт другую и возвращает её результат.** Она добавляет прыжок при чтении и ничего не объясняет.

Не так — три функции, каждую зовут один раз, две из них ничего не делают сами:

```ts
const recordExtractionFailure = Effect.fn('recordExtractionFailure')(function* (rawJob, error) {
  return yield* markRawJobFailed(rawJob.id, error);
});

const saveAndLinkVacancy = Effect.fn('saveAndLinkVacancy')(function* (rawJob, answer) {
  return yield* saveVacancyAndLinkRawJob(rawJob, answer);
});

const parseRawJob = Effect.fn('parseRawJob')(function* (rawJob) {
  const extractor = yield* RawJobExtractor;
  const answer = yield* Effect.result(extractor.extract(rawJob));
  if (Result.isFailure(answer)) return yield* recordExtractionFailure(rawJob, answer.failure);
  return yield* saveAndLinkVacancy(rawJob, answer.success);
});
```

Так — сценарий целиком на виду, вынесены только запросы и чистое правило:

```ts
const parseRawJob = Effect.fn('parseRawJob')(function* (rawJob: ClaimedRawJob) {
  const extractor = yield* RawJobExtractor;

  const answer = yield* Effect.result(extractor.extract(rawJob));
  if (Result.isFailure(answer)) {
    if (failsOnlyThisRawJob(answer.failure)) return yield* markRawJobFailed(rawJob.id, answer.failure);
    return yield* answer.failure;
  }

  return yield* saveVacancyAndLinkRawJob(rawJob, answer.success);
});
```

## Логирование

- **Пиши в лог только через `Effect.logInfo` / `logWarning` / `logError` / `logDebug`.** Поля записи и модуль — `Effect.annotateLogs({ module: '…', … })`. Минимальный уровень задаёт `LOG_LEVEL`, а не код.
- **Логгер не передаётся в функцию** — ни аргументом, ни в options. `fn(db, input, { log })` — ошибка. Слой логгера ставит только `apps/web/src/runtime.ts`, пакеты его не ставят.
- **Ошибку пишет в лог тот, кто решает, что с ней делать.** Функция, которая вернула ошибку, её не логирует, иначе одна ошибка попадёт в лог дважды. Итог и сбой запуска пишет `runEffect`.
- **Ошибка в лог — целиком:** `Effect.logError('сообщение', cause)`, логгер выведет цепочку и стек.

## Тесты

Тест проверяет наш код: что он вычисляет и решает, как сводит ошибки библиотек к нашим ошибкам, дают ли наши настройки нужный нам результат (вес полей в поиске, формат записи лога, upsert по нашему ключу).

- **Перед тестом спроси: упадёт ли он, если ошибёмся мы, а библиотека работает как задокументировано?** Если упасть он может только при поломке библиотеки — тест не нужен.
- **Не пишем тесты на то, что гарантирует не наш код:** что Postgres соблюдает `CHECK`, `UNIQUE`, `FOREIGN KEY`, `NOT NULL`, выбирает индекс, стеммит слова; что drizzle генерирует SQL по схеме (это сверяет CI); что `Schema` валидирует, `Effect.retry` повторяет, логгер выводит уровни.
- **Общие утилиты тестов пакета — в его файлах `*.test-utils.ts`.**
- **Тест, который пишет в базу, работает в откатываемой транзакции и сам базу не чистит.** Весь тест — один эффект внутри `runInRolledBackTransaction` из `src/db.test-utils.ts` пакета: всё, что он записал, откатится, даже если тест упал, а соседние файлы тестов его строк не увидят. Ручные `delete` после теста забывают про упавший тест, новую таблицу или id и оставляют мусор, который ломает следующие прогоны.
