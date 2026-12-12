# AGENTS.md

## Комментарии в коде

- **В коде не пишем комментариев** — ни `//`, ни `/** */`. То, что объясняет код, выражаем именами функций, типов и переменных; какой шаг выносить в функцию, решает правило «Когда выносить функцию» из раздела «Effect». Правила предметной области, причины решений и эджкейсы пишем в `AGENTS.md` пакета, замысел будущей работы — в плане (`docs/plans`).
- **Старые комментарии удаляем постепенно:** файл, который рефакторишь, очисти от комментариев целиком. Если комментарий хранит знание, которого больше нигде нет, сначала перенеси его в `AGENTS.md` пакета (раздел «Правила», «Эджкейсы» или «Ограничения») или в имя.
- Исключение — директивы инструментов, например `// oxlint-disable-next-line <правило> -- <причина>`.

## Документация пакетов

У каждого пакета в `packages/*` и у `apps/web` один документ — `AGENTS.md` по шаблону [`docs/package-agents-template.md`](docs/package-agents-template.md): там же правила, как его писать. README в пакетах не заводим.

- **Меняешь поведение пакета — в том же изменении правишь его `AGENTS.md`:** экспорт, правило, зависимость.

## Effect

Effect-код пишем на `effect@4.1.4`. Сверяйся с установленной версией (`node_modules/effect` пакета, который от неё зависит), а не с памятью: API третьей версии здесь нет.

- **Точка входа — обычная функция `Effect.fn`, а не сервис.** Точка входа — то, что зовёт роут, крон, страница или скрипт: пайплайн, сценарий. Её `R` — всё, что нужно ей и функциям, которые она зовёт; подставляет это рантайм точки входа.
- **Код с зависимостью сам берёт её из контекста: `const db = yield* Db`.** Так пишутся запросы к базе: обычные функции рядом с пайплайном, который их зовёт, без репозиториев. Фабрики `make*`, которые берут зависимости и возвращают набор функций, не заводим. Чистые функции получают данные.
- **Сервис (тег и слой) — только у того, что ходит наружу или держит ресурс:** пул базы (`Db`), сеть (`BoardFetcher`), модель, очередь. Его подменяют подделкой в тесте. Остальное — функции.
- **Методы сервиса имеют `R = never`.** Сервис берёт свои зависимости в `make` и подставляет во внутренние функции комбинатором метода, наружу они не торчат: `BoardFetcher` берёт `HttpClient` и отдаёт `fetchJobs` с `Effect.provideService(HttpClient.HttpClient, client)`.
- **Сервис — `Context.Service<Self, Shape>()('@job-market/<пакет>/<Имя>')` или `Context.Service<Self>()('…', { make })`.** Его `layer` готов к запуску: свои продакшен-зависимости (HTTP-клиент, SDK модели) он ставит сам. `layerWithoutDependencies` оставляет зависимости в `R`; заводи его, только когда кто-то подставляет зависимости сам (тест, eval). Сервис, чью реализацию даёт приложение (очереди), слоя в пакете не имеет.
- **Рантайм точки входа подставляет слои всего, что есть в `R` её функции:**

  ```ts
  const cronRuntime = runtimeFor(Layer.mergeAll(BoardFetcher.layer, Db.layer));
  const run = await runEffect(cronRuntime, runBoardPipeline(), {
    module: 'cron-api-boards',
    name: 'API boards run',
    summary: ({ boards, fetched, inserted }) => ({ boards, fetched, inserted }),
  });
  ```

  `runtimeFor` из `apps/web/src/runtime.ts` добавляет слой логгера. Рантайм — константа модуля точки входа: роута, крона, группы страниц, скрипта. Забытый слой ловит компилятор. Все рантаймы процесса строят слои через один `MemoMap`: Vercel может собрать несколько роутов в одну функцию, и без общего `MemoMap` два рантайма с `Db.layer` подняли бы два пула.
- **Подделка — `Layer.succeed(X, X.of({ ... }))` или `Effect.provideService` прямо в тесте.** Пакет фабрик подделок не экспортирует: ни входов вроде `./test-utils`, ни статических методов-подделок в `src`. Общие утилиты тестов одного пакета лежат в его файлах `*.test-utils.ts`.
- **Ошибки — `Schema.TaggedError` с исходной ошибкой в `cause: Schema.Defect()`,** без общего базового класса; бросай `return yield* new XError({ ... })`. Когда своя ошибка нужна, а когда нет — подраздел «Ошибки».
- **Ожидаемое — в канал ошибок, сломанный инвариант — дефект.** В канал идёт то, что вызывающий может обработать; `Effect.orDie` — только для сломанного инварианта. Не глотай ошибку молча: `Effect.catch(() => Effect.succeed(...))` или `Effect.ignore` без лога и без правила в `AGENTS.md` пакета не пишем.
- **Функция — `Effect.fn('имя')(function* (...) { ... })`,** а не функция, которая возвращает `Effect.gen`. Тело пишется по подразделу «Линейный код».
- **Функция не возвращает `Error | T`.** Ожидаемый сбой чистой синхронной функции — `Result` из `effect` с `Schema.TaggedError` в ошибке или `undefined`, когда причина вызывающему не нужна. В Effect-коде `Result` разворачивает `Effect.fromResult`: `yield*` его не принимает. Исключение — край приложения: `runEffect` в `apps/web` отдаёт страницам и роутам `Promise<Error | A>`.
- **Зависимости берутся из контекста, а не аргументами функций:** функция и `make` сервиса делают `yield* Db`, методы сервиса подставляют экземпляр из замыкания. Клиенты и сервисы аргументами не передаются, чистые функции получают данные, а не клиентов.
- **Конфигурация — через `Config`, секреты — `Config.Redacted`.** `process.env` в Effect-коде пакетов не читаем.
- **Время — из `Clock` или `DateTime`, повторы и таймауты — `Schedule` и `Effect.timeout`,** в тестах — `TestClock` из `effect/testing`. `Date.now()`, `new Date()` и `setTimeout` в Effect-коде ломают `TestClock`.
- **Параллелизм — `Effect.forEach`/`Effect.all` с явным `concurrency`:** по умолчанию они последовательны. `Promise.all` внутри Effect не используем.
- **Внешние данные разбирает `Schema`,** zod не используем.
- **На Effect не переводим чистые синхронные функции и скрипты сборки:** они от этого не становятся проще.

### Граница запуска

- **Эффект запускает только `runEffect` из `apps/web/src/runtime.ts`.** Точка входа отдаёт ему одну `Effect.fn`, а сценарий из нескольких шагов зовёт их подряд через `yield*` внутри этой функции. `Effect.run*` и ручной разбор `Exit` (`Effect.exit`, `Exit.*`) есть только в `runtime.ts`, скриптах и тестах: это проверяет oxlint (`no-restricted-properties`).
- **Итог и сбой запуска пишет в лог `runEffect`.** Точка входа передаёт `{ module, name, annotations?, summary? }`. Сбой — `'<name> failed'` с `Cause`, `status: 'failed'` и `durationMs`. Успех, если задан `summary`, — `'<name> finished'` с `status: 'ok'`, `durationMs` и полями из `summary`. Своей обёртки с `tapCause` или разбором `Exit` ради лога точка входа не пишет.

До:

```ts
const runAndLogBoardPipeline = Effect.fn('runAndLogBoardPipeline')(function* () {
  const [duration, exit] = yield* Effect.timed(Effect.exit(runBoardPipeline()));
  if (Exit.isFailure(exit)) {
    yield* Effect.logError('API boards run failed', exit.cause);
    return yield* exit;
  }
  yield* Effect.logInfo('API boards run finished');
  return exit.value;
});
```

После:

```ts
const run = await runEffect(cronRuntime, runBoardPipeline(), {
  module: 'cron-api-boards',
  name: 'API boards run',
  summary: ({ boards, fetched, inserted }) => ({ boards, fetched, inserted }),
});
```

### Линейный код

- **Цепочка шагов — плоская.** Плоский `pipe`, где каждый `flatMap`/`map` берёт результат предыдущего шага, — нормально. Вложенность запрещена: `flatMap` или `andThen` внутри колбэка другого `flatMap`, `andThen` или `tap`. Это ловит ast-grep (`ast-grep/rules/no-nested-flatmap.yml`).
- **Когда шагу нужен не только результат предыдущего, пишем через `yield*` в `Effect.fn` или `Effect.gen`:** результат шага — переменная, любой следующий шаг её берёт. Колбэк внутри колбэка ради доступа к раннему результату не пишем.
- **Дополнительные аргументы `Effect.fn` — только сквозные комбинаторы, которым не нужны аргументы функции:** `Effect.timeout(...)`, `Effect.annotateLogs(...)`. Обработку ошибок вторым аргументом вида `(effect, ...args) => …` не пишем: ошибку ловят в теле через `catchTag` или `Effect.result`.

Можно — плоский `pipe`:

```ts
return yield* client.get(url).pipe(
  Effect.flatMap((response) => response.json),
  Effect.flatMap(Schema.decodeUnknownEffect(GreenhouseJobsResponse)),
  Effect.map((response) => response.jobs),
  Effect.timeout(REQUEST_TIMEOUT),
  Effect.mapError((cause) => new BoardFetchError({ provider: 'greenhouse', url: boardUrl, cause })),
);
```

Нельзя — вложенный `flatMap`, чтобы последний шаг увидел и строку, и ответ модели:

```ts
return yield* loadRawJob(rawJobId).pipe(
  Effect.flatMap((rawJob) =>
    extractor.extract(rawJob).pipe(
      Effect.flatMap((answer) => saveRawJobVacancy(rawJob, answer)),
    ),
  ),
);
```

После:

```ts
const rawJob = yield* loadRawJob(rawJobId);
const answer = yield* extractor.extract(rawJob);
return yield* saveRawJobVacancy(rawJob, answer);
```

### Ошибки

- **Не создавай новую ошибку, если её единственная задача — нести контекст, который уже есть у того, кто её обрабатывает.** Пробрасывай исходную ошибку как есть, а контекст добавляй там, где ошибку ловят. Поле ошибки нужно, когда без него ошибка теряет смысл: `RawJobAlreadyParsed` с `rawJobId` — это и есть «строка уже разобрана».
- **Чужие ошибки (`SqlError`, `AiError`, `HttpClientError`) без нового смысла не переупаковываем.** Своя ошибка нужна там, где пакет даёт границу со своим смыслом, который вызывающий отличает от чужих: `BoardFetchError` — доска не прочитана целиком, какой бы ни была причина.
- **Конкретную ошибку ловим через `catchTag` там, где есть контекст для решения.** `Effect.result` + `if` пишем, только когда решение зависит от свойств самой ошибки (какие причины касаются одной записи, а какие идут дальше): один раз у шага, предикат — чистая функция, остальное уходит дальше `return yield* error`. `Effect.result` не ставим на каждый шаг и не пишем вместо `catchTag` для одного тега.

До: своя ошибка только переносит `rawJobId`, который у `parseRawJob` и так есть.

```ts
class ExtractionError extends Schema.TaggedError<ExtractionError>()('ExtractionError', {
  rawJobId: Schema.String,
  cause: Schema.Defect(),
}) {}

extractor.extract(rawJob).pipe(
  Effect.mapError((cause) => new ExtractionError({ rawJobId: rawJob.id, cause })),
);
```

После: `AiError` идёт как есть, решение по его причине — один `Effect.result`, единственный тег ловит `catchTag`.

```ts
const parseRawJob = Effect.fn('parseRawJob')(function* (rawJob: ClaimedRawJob) {
  const extractor = yield* RawJobExtractor;
  const db = yield* Db;

  const answer = yield* Effect.result(extractor.extract(rawJob));
  if (Result.isFailure(answer)) {
    if (failsOnlyThisRawJob(answer.failure))
      return yield* markRawJobFailed(rawJob.id, answer.failure);
    return yield* answer.failure;
  }

  return yield* db
    .transaction(() => saveRawJobVacancy(rawJob, answer.success))
    .pipe(
      Effect.as<RawJobOutcome>('done'),
      Effect.catchTag('RawJobAlreadyParsed', () => Effect.succeed<RawJobOutcome>('skipped')),
    );
});
```

### Когда выносить функцию

- **Сценарий читается сверху вниз в одном месте:** функция-сценарий показывает все свои шаги и их порядок.
- **Выносим** шаг со смыслом в задаче, у которого есть имя из её словаря (`saveVacancy`, `linkRawJob`, `vacancyDraftOf`), и шаг другого уровня, когда в одной функции смешаны чистая логика и работа с базой или сетью: запрос, вызов сети и чистое вычисление живут отдельно от сценария.
- **Не выносим прокладки:** функцию, которая только передаёт результат или ошибку дальше, функцию, чьё имя пересказывает её две строки, и шаг, которому имя нужно только вместо комментария.

До: четыре функции, каждую зовут один раз, сценарий размазан по ним.

```ts
function lastErrorOf(error) { … }
const recordExtractionFailure = Effect.fn(…)(function* (error) { … });
const saveAndLinkVacancy = Effect.fn(…)(function* (rawJob, answer) { … });
const parseRawJob = Effect.fn('parseRawJob')(function* (rawJob) {
  const answer = yield* Effect.result(extractor.extract(rawJob));
  if (Result.isFailure(answer)) return yield* recordExtractionFailure(answer.failure);
  return yield* saveAndLinkVacancy(rawJob, answer.success);
});
```

После: `parseRawJob` из подраздела «Ошибки» и рядом два выноса: `saveRawJobVacancy` (записать вакансию и связать строку) — шаг со смыслом, который идёт в транзакцию; `failsOnlyThisRawJob` — чистое правило, какие сбои касаются только этой строки. `markRawJobFailed` лежит с остальными запросами к `raw_jobs`.

## Без лишнего

Ревью блокирует нарушение любого правила этого файла. Чаще всего нарушают эти: дубли и поведение сверх задачи (ниже), прокладки (раздел «Effect», «Когда выносить функцию»), ручной `Exit` и своя обёртка с логом итога (раздел «Effect», «Граница запуска»), переупаковка ошибок (раздел «Effect», «Ошибки»), вложенный `flatMap`/`andThen` и обработка ошибок вторым аргументом `Effect.fn` (раздел «Effect», «Линейный код»).

- **Без дублей.** Тот же или почти тот же код в двух местах сводится к одной функции или к вызову готовой: две копии расходятся при первой правке.
- **Код делает только то, что просит задача.** Лишний шаг или обработка случая, которого в issue нет, — поведение, которое никто не утверждал. Если случай кажется важным, его место — вопрос в разделе описания PR «Открытые вопросы» (раздел «Задачи и pull request»).

## Логирование

Логгер один — стандартный логгер Effect.

- **Логи пишутся только через `Effect.logInfo`/`Effect.logWarning`/`Effect.logError`/`Effect.logDebug`.** Страницы и роуты `apps/web` пишут в лог внутри эффекта, который отдают в `runEffect`; итог и сбой запуска пишет сам `runEffect` (раздел «Effect», «Граница запуска»). Контекст модуля и поля записи — `Effect.annotateLogs({ module: '…', … })`.
- **Логгер ставит приложение один раз** — слой логгера в рантайме `apps/web/src/runtime.ts`. Пакеты слой логгера не ставят.
- **Логгер не передаётся аргументом функции,** не кладётся в options, deps или контекст вызова. Сигнатура вида `fn(db, input, { log })` — ошибка.
- **Ошибка — `Cause` в `Effect.logError(сообщение, cause)`:** логгер выводит её целиком, с цепочкой и стеком.
- **Ошибку пишет в лог тот, кто решает, что с ней делать,** обычно вызывающий. Функция, которая вернула ошибку, её не логирует, иначе одна ошибка попадёт в лог дважды.
- Минимальный уровень задаёт переменная окружения `LOG_LEVEL`, а не код, который пишет в лог.
- Сигнатуры в планах (`docs/plans`) подчиняются тем же правилам.

## Тесты

Тест проверяет наш код: логику, решения и связку, которые написали мы. Поведение библиотек, фреймворков и Postgres не тестируем — за него отвечают их авторы.

- **Перед тем как писать тест, спроси: упадёт ли он, если ошибёмся мы, а библиотека будет работать как задокументировано?** Если упасть он может только при поломке библиотеки — тест не нужен.
- **Не пишем тесты, которые:**
  - проверяют, что Postgres соблюдает объявленные `CHECK`, `UNIQUE`, `FOREIGN KEY`, `NOT NULL`, выбирает индекс в `EXPLAIN`, стеммит слова или разбирает синтаксис `websearch_to_tsquery`;
  - проверяют, что drizzle генерирует нужный SQL из схемы — схему и миграции сверяет шаг CI «Migrations match the schema», а применение миграций в CI ловит ошибки SQL;
  - проверяют штатные возможности библиотеки, через которые наш код просто передаёт параметр: уровни и формат вывода логгера Effect, валидацию `Schema` по схеме, повторы `Effect.retry` и т. п.
- **Тестируем:** что вычисляет и решает наш код; как он сводит ошибки библиотеки к нашим типам ошибок; что наши настройки дают нужный нам результат, когда сам результат — наше решение (вес полей в поиске, состав поискового вектора, формат записи лога, upsert по нашему ключу).
- Тесты на базе требуют поднятой тестовой базы: `pnpm db:up && pnpm db:migrate:test` из корня.
- **Пакет с тестами на базе берёт окружение из своего `.env.test`:** скрипт `test` запускается с `--env-file=.env.test`, файл лежит в git (в нём только адрес локальной тестовой базы `postgres://job_market:job_market@localhost:5433/job_market_test`, без секретов). На файлы `apps/web` пакеты не ссылаются: от приложения не зависит никто. Пакету без тестов на базе `--env-file` не нужен.
- Тест-кейсы в планах (`docs/plans`) подчиняются тому же правилу.

## Проверки

- **`pnpm check` запускает `format:check`, `lint` и `check-types` в каждом пакете через turbo,** у каждого пакета свои конфиги, наследующие `@job-market/oxfmt-config`, `@job-market/oxlint-config` и `@job-market/typescript-config`. Правила линтера — `packages/oxlint-config/AGENTS.md`.
- **`check-types` в пакетах с Effect запускает `effect-tsgo tsc`:** это `tsc` с диагностиками Effect из `@effect/tsgo` (`concurrency` у `forEach`/`all`, `Date` и таймеры в Effect-коде, `catchTag` вместо разбора `_tag` и другие). Набор и строгость диагностик — плагин `@effect/language-service` в `@job-market/typescript-config`.
- **Затем `turbo boundaries` и `knip`.** Boundaries: у каждого пакета тег в его `turbo.json`, разрешённые направления зависимостей — в корневом `turbo.json` (`tooling` ← `infra` ← `domain` ← `pipeline` ← `orchestration`; `app` — `apps/web`, от него не зависит никто). Knip (`knip.json`) ищет неиспользуемые файлы, экспорты и зависимости: экспорт, нужный только внутри файла, пишется без `export`, тесты — точки входа.
- **Последний шаг — `pnpm effect-patterns`:** ast-grep по правилам из `ast-grep/rules` (`sgconfig.yml` в корне) ищет вложенный `flatMap`/`andThen`, а `ast-grep test` сверяет сами правила с примерами из `ast-grep/tests`.
- **Файлы вне пакетов** (`README.md`, `docs/`, корневые json и yaml) не форматируются и не линтятся: у корня нет своих конфигов.

## Новый пакет

- **Файлы:** `package.json`, `tsconfig.json`, `.oxlintrc.json`, `oxfmt.config.ts`, `turbo.json` с тегом по образцу `packages/geo`. `.oxlintrc.json` подключает `@job-market/oxlint-config` через `extends`, `oxfmt.config.ts` реэкспортирует `baseConfig` из `@job-market/oxfmt-config`.
- **Скрипты:** `check-types`, `lint`, `format`, `format:check`; `lint:fix` и `test`, если нужны. Тестам на базе — свой `.env.test` (раздел «Тесты»).
- **Снятые ответы внешних сервисов лежат в `fixtures/` и исключены из oxfmt** в `oxfmt.config.ts` пакета: форматирование изменило бы ответ, который проверяет тест.
- **Конфиг-пакеты ссылаются друг на друга относительными путями** (`../oxlint-config/base.json`), а не зависимостями: иначе цикл в графе turbo.
- **Пакет, который попадает в сборку `apps/web` (напрямую или через другой пакет), добавь в `transpilePackages`** в `apps/web/next.config.ts`.
- **`AGENTS.md` по шаблону** [`docs/package-agents-template.md`](docs/package-agents-template.md).

## Задачи и pull request

Как устроен процесс целиком — доска, агент по задачам, ревью в CI, раунды исправлений, `@claude` — описано в [`docs/agents-workflow.md`](docs/agents-workflow.md). Здесь — то, что нужно каждому, кто пишет код по задаче.

- **Описание PR начинается с раздела «## Задача»:** зачем изменение, что должно получиться и критерии готовности списком; задача из issue — строка `Closes #N`. Изменения сверх задачи перечисли там же с причиной. Если описание расходится с issue, прав issue. Без раздела «Задача» ревью не пройдёт.
- **Если issue или документ (`docs/architecture`, `docs/plans`) расходится с `AGENTS.md`, прав `AGENTS.md`.** Сигнатуры, ошибки и примеры кода в issue и документах — набросок, а не образец: код пишется по правилам `AGENTS.md`, а отступление от наброска называется в описании PR.
- **Вопрос, на который issue не отвечает, агент сам не решает.** Он делает самый простой вариант, который укладывается в issue, без поведения сверх него, и пишет вопрос в раздел описания PR «## Открытые вопросы» после «Задачи»: вопрос и выбранный вариант. Человек ответит при ревью.
- **Замечания ревью сначала проверяют, а потом правят или оспаривают** — `docs/agents-workflow.md`, раздел «Ответ на ревью». Замечание, которое начинается с «Не блокирует:», можно не исправлять.
- **Перед пушем в ветку открытого PR — `git pull --rebase origin <ветка>`:** в неё пушат несколько авторов. Конфликт разрешай, сохраняя чужие изменения; историю не переписывай, force-push запрещён.
- **Метки, мерж и закрытие тредов ревью — не дело автора PR.** Мержит человек, треды закрывает ревьюер.
