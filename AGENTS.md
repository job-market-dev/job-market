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
- **Поменял поведение пакета — в том же изменении поправь его `AGENTS.md`:** экспорт, правило, зависимость. Как писать этот документ — [`docs/agents-workflow/package-agents-template.md`](docs/agents-workflow/package-agents-template.md).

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

**Код пакета — сервисы.** Сервис — `Context.Service` с `make`: методы объявлены внутри `make`, зависимости `make` берёт через `yield*`, а методы их не требуют. Так тот, кто зовёт метод, не знает, что внутри база или HTTP-клиент, а тест подменяет сервис целиком. Чистые расчёты (`newVacancyOf`, `contentHashOf`) остаются функциями.

**Сервис вызывает только то, что получил через `yield*` в своём `make`.** Импортирует он только контракты: типы, схемы, ошибки и теги других сервисов, но не их функции и не их запросы.

**Запросы к таблице живут в сервисе этой таблицы.** `Boards` — единственный, кто пишет SQL к `boards`, `ProviderVacancies` — к `provider_vacancies`, `Vacancies` — к `vacancies` и `vacancy_locations`. Сценарий (`Scheduler`, `Fetcher`, `Parser`) базу напрямую не трогает, а зовёт методы этих сервисов. Исключение — транзакция: её открывает сценарий (`Db.transaction` вокруг `Vacancies.save` и `ProviderVacancies.link`), потому что только он знает, какие записи должны пройти вместе.

**Сервис и его тип лежат в своей папке пакета.** Папка — сервис сценария (`scheduler/`, `fetcher/`, `parser/`) или сущность (`board/`, `provider-vacancy/`) с сервисом таблицы и её контрактами; тесты папки — в её подпапке `spec/`.

Не так — сценарий сам пишет SQL и зовёт чужую функцию напрямую:

```ts
export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const db = yield* Db;
  const due = yield* db.update(boards).set({ ... }).returning();
  yield* Effect.forEach(due, (board) => fetchBoardJobs(board), { concurrency: 5 });
});
```

Так:

```ts
export class Scheduler extends Context.Service<Scheduler>()('@job-market/boards/Scheduler', {
  make: Effect.gen(function* () {
    const boards = yield* Boards;
    const fetcher = yield* Fetcher;
    const run = Effect.fn('Scheduler.run')(function* () {
      const due = yield* boards.claimDue(BOARDS_PER_RUN);
      return yield* Effect.forEach(due, (board) => fetcher.run(board), { concurrency: POLL_CONCURRENCY });
    });
    return { run };
  }),
}) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);
  static readonly layer = this.layerWithoutDependencies.pipe(Layer.provide([Boards.layer, Fetcher.layer]));
}
```

**Сервис таблицы берёт `Db` в `make`:**

```ts
export class Boards extends Context.Service<Boards>()('@job-market/boards/Boards', {
  make: Effect.gen(function* () {
    const db = yield* Db;
    const claimDue = Effect.fn('Boards.claimDue')(function* (limit: number) {
      const now = yield* DateTime.now;
      return yield* db.update(boards).set({ ... }).where(...).returning();
    });
    return { claimDue };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(Layer.provide(Db.layer));
}
```

Сервис без `make` объявляется так: `Context.Service<Self, Shape>()('@job-market/<пакет>/<Имя>')`. `layer` готов к запуску: продакшен-зависимости он ставит сам. `layerWithoutDependencies` заводи, только если кто-то подставляет зависимости сам (тест, eval). Сервис, реализацию которого даёт приложение (очередь `Queue`), — только тег, слоя в пакете у него нет.

**Тип строки таблицы называется по сущности, без `Row`:** `Board` — строка из базы, `NewBoard` — данные для вставки (`typeof boards.$inferSelect` / `$inferInsert`). `pnpm docs:generate` выводит эти имена в `database.md` и падает на `BoardRow`.

**Сущность, которая уже подготовлена, но ещё не записана в базу, называется `New<Сущность>`,** а не `Draft`, `Input` или по источнику: по имени видно, что строки в базе ещё нет. Так называется и тип пакета, если он отличается от типа вставки `@job-market/database` — без части полей или со своими полями: `NewVacancy` — вход `Vacancies.save`, `NewProviderVacancy` — вакансия доски без `board_id`. Функция, которая её собирает, — `new<Сущность>Of` (`newVacancyOf`).

### Запуск

**Эффект запускает только `runEffect` из `apps/web/src/runtime.ts`, и он же пишет в лог итог и сбой запуска.** Точка входа (роут, крон, страница, скрипт) — обычная `Effect.fn`, не сервис; она отдаётся в `runEffect` вместе с именем для лога, а `runEffect` возвращает странице или роуту `Promise<Error | A>`. Сценарий из нескольких шагов — это одна `Effect.fn`, которая зовёт шаги подряд. `Effect.run*`, `Effect.exit` и `Exit.*` вне `runtime.ts`, скриптов и тестов запрещает линтер.

Не так — своя обёртка ради лога:

```ts
const runAndLogBoardPipeline = Effect.fn('runAndLogBoardPipeline')(function* () {
  const scheduler = yield* Scheduler;
  const exit = yield* Effect.exit(scheduler.run());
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
const cronRuntime = runtimeFor(Scheduler.layer);

const run = await runEffect(cronRuntime, Scheduler.use((scheduler) => scheduler.run()), {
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
return yield* loadProviderVacancy(providerVacancyId).pipe(
  Effect.flatMap((providerVacancy) =>
    extractor.extract(providerVacancy).pipe(Effect.flatMap((answer) => saveVacancyAndLinkProviderVacancy(providerVacancy, answer))),
  ),
);
```

Так:

```ts
const providerVacancy = yield* loadProviderVacancy(providerVacancyId);
const answer = yield* extractor.extract(providerVacancy);
return yield* saveVacancyAndLinkProviderVacancy(providerVacancy, answer);
```

**Плоский `pipe` — можно,** если каждый шаг берёт только результат предыдущего: `client.get(url).pipe(Effect.flatMap(...), Effect.map(...), Effect.timeout(...))`. Вложенный `flatMap`/`andThen` ловит `pnpm check`.

**Ошибки обрабатывай в теле функции, а не вторым аргументом `Effect.fn`.** Вторым аргументом можно передать только то, что не смотрит на аргументы функции: `Effect.timeout(...)`, `Effect.annotateLogs(...)`, `Effect.provideService(...)`.

Не так:

```ts
const parseProviderVacancy = Effect.fn('parseProviderVacancy')(
  function* (providerVacancy: ClaimedProviderVacancy) { ... },
  (effect, providerVacancy) => effect.pipe(Effect.catchTag('AiError', (error) => markProviderVacancyFailed(providerVacancy.id, error))),
);
```

Так — `catchTag` внутри, рядом с шагом, который падает (пример в «Ошибках»).

### Ошибки

**Чужую ошибку пробрасывай как есть.** `SqlError`, `AiError`, `HttpClientError` не заворачивай в свою, если своя ничего не добавляет, кроме данных, которые у вызывающего уже есть.

Не так — `ExtractionError` только переносит `providerVacancyId`, а `parseProviderVacancy` и так его знает:

```ts
const answer = yield* extractor
  .extract(providerVacancy)
  .pipe(Effect.mapError((cause) => new ExtractionError({ providerVacancyId: providerVacancy.id, cause })));
```

Так:

```ts
const answer = yield* extractor.extract(providerVacancy);
```

**Свою ошибку заводи, только если кто-то будет ловить её отдельно от других.** Проверка: будет ли `catchTag('ТвояОшибка', …)` или решение по ней. `ProviderVacancyAlreadyParsed` ловят, чтобы пропустить строку: это не сбой, а «уже сделано». `BoardFetchError` значит «доску не прочитали целиком», какой бы ни была причина. Бросай так: `return yield* new ProviderVacancyAlreadyParsed({ providerVacancyId })`.

**Ловишь одну ошибку — `catchTag`:**

```ts
return yield* saveVacancyAndLinkProviderVacancy(providerVacancy, answer).pipe(
  Effect.as<ProviderVacancyOutcome>('done'),
  Effect.catchTag('ProviderVacancyAlreadyParsed', () => Effect.succeed<ProviderVacancyOutcome>('skipped')),
);
```

**`Effect.result` + `if` — только когда решение зависит от того, что внутри ошибки.** Например, одни причины касаются только этой строки, а остальные должны остановить запуск. Какие причины — чистая функция:

```ts
const answer = yield* Effect.result(extractor.extract(providerVacancy));
if (Result.isFailure(answer)) {
  if (failsOnlyThisProviderVacancy(answer.failure)) return yield* markProviderVacancyFailed(providerVacancy.id, answer.failure);
  return yield* answer.failure;
}
```

Не ставь `Effect.result` на каждый шаг «на всякий случай» и не пиши его вместо `catchTag` ради одного тега.

**Ошибку, которую никто не может обработать, превращай в дефект (`Effect.orDie`) только при сломанном инварианте** — когда так не может быть, если код верен. Всё, что может случиться в работе (нет сети, нет строки), остаётся в канале ошибок.

**Не глотай ошибку молча.** `Effect.catch(() => Effect.succeed(...))` и `Effect.ignore` — только с записью в лог или с правилом в `AGENTS.md` пакета, почему её можно пропустить.

### Когда выносить функцию

**Сценарий показывает все свои шаги в одном месте.** Читатель понимает, что делает `parseProviderVacancy`, не открывая другие функции.

**Выноси шаг в функцию, если это:**
- запрос к базе — метод сервиса этой таблицы (`ProviderVacancies.markFailed`, `ProviderVacancies.load`); вызов сети — метод своего сервиса (`Extractor.extract`);
- чистый расчёт или правило (`failsOnlyThisProviderVacancy`, `newVacancyOf`) — его удобно проверить тестом;
- код, который нужен в нескольких местах.

**Не выноси функцию, которая только зовёт другую и возвращает её результат.** Она добавляет прыжок при чтении и ничего не объясняет.

Не так — три функции, каждую зовут один раз, две из них ничего не делают сами:

```ts
const recordExtractionFailure = Effect.fn('recordExtractionFailure')(function* (providerVacancy, error) {
  return yield* markProviderVacancyFailed(providerVacancy.id, error);
});

const saveAndLinkVacancy = Effect.fn('saveAndLinkVacancy')(function* (providerVacancy, answer) {
  return yield* saveVacancyAndLinkProviderVacancy(providerVacancy, answer);
});

const parseProviderVacancy = Effect.fn('parseProviderVacancy')(function* (providerVacancy) {
  const extractor = yield* Extractor;
  const answer = yield* Effect.result(extractor.extract(providerVacancy));
  if (Result.isFailure(answer)) return yield* recordExtractionFailure(providerVacancy, answer.failure);
  return yield* saveAndLinkVacancy(providerVacancy, answer.success);
});
```

Так — сценарий целиком на виду, вынесены только запросы и чистое правило:

```ts
const parseProviderVacancy = Effect.fn('parseProviderVacancy')(function* (providerVacancy: ClaimedProviderVacancy) {
  const extractor = yield* Extractor;

  const answer = yield* Effect.result(extractor.extract(providerVacancy));
  if (Result.isFailure(answer)) {
    if (failsOnlyThisProviderVacancy(answer.failure)) return yield* markProviderVacancyFailed(providerVacancy.id, answer.failure);
    return yield* answer.failure;
  }

  return yield* saveVacancyAndLinkProviderVacancy(providerVacancy, answer.success);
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
- **Тесты лежат в папке `spec` рядом с модулем, а не среди файлов кода.** Модуль `src/fetcher/fetcher.ts` — тест `src/fetcher/spec/fetcher.test.ts`. Скрипт `test` пакета запускает только `src/**/spec/*.test.ts`, а `pnpm tests:check` (входит в `pnpm check`) падает на файле `*.test.ts` или `*.test-utils.ts` вне `spec`. Скрытые тесты эвалов в `evals/tasks` — снимки старых коммитов, проверка их пропускает.
- **У каждого модуля есть тест.** Новый модуль или новое поведение модуля приходит вместе с тестом в том же PR. Без теста остаётся только модуль, в котором нечего проверять по правилам этого раздела: склейка слоёв, типы, вызов библиотеки без нашей логики.
- **Общие утилиты тестов пакета — в его файлах `*.test-utils.ts`, тоже в `spec`** (`src/spec/db.test-utils.ts`).
- **Тест, который пишет в базу, работает в откатываемой транзакции и сам базу не чистит.** Весь тест — один эффект внутри `runInRolledBackTransaction` из `src/spec/db.test-utils.ts` пакета: всё, что он записал, откатится, даже если тест упал, а соседние файлы тестов его строк не увидят. Ручные `delete` после теста забывают про упавший тест, новую таблицу или id и оставляют мусор, который ломает следующие прогоны.
