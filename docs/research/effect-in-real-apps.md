# Как реальные приложения на Effect делят код на сервисы и функции

Исследование 2026-12-10. Разобраны пять открытых приложений, которые работают в проде на Effect,
и официальные материалы Effect. Цель — понять, как на практике решают «это сервис или
функция», где живёт доступ к базе, где сценарии (пайплайны), как тестируют, и как каждый подход
лёг бы на наш `BoardPipeline` из PR #32.

Пометки в тексте:

- **[Факт]** — цитата или код из источника, со ссылкой на файл и строку.
- **[Вывод]** — моё толкование: в источнике так прямо не сказано.

Ссылки ведут на конкретные коммиты, поэтому строки не уедут.

## Коротко

1. **Внешний мир — сервис везде.** HTTP-клиент, GitHub, модель, файловая система, очередь: во
   всех пяти приложениях это сервис с тегом и слоем. Тут расхождений нет. [Факт]
2. **Чистая логика — функция везде.** t3code и opencode пишут это в правилах прямо: чистую работу
   (имя, разбор, форматирование) в Effect не заворачивают и в сервис не кладут. [Факт]
3. **Доступ к базе — чаще сервис-репозиторий.** t3code, Hazel, Cap и пример из документации Effect
   держат запросы в сервисе (`XxxRepository`, `XxxRepo`), который берёт клиента базы в `make`.
   Но во всех трёх больших приложениях есть и обычные функции, которые сами делают
   `yield* SqlClient` / `yield* Database`, ровно как у нас сейчас. [Факт]
4. **Сценарий (наш пайплайн) — метод сервиса.** В t3code, opencode и Cap сценарий — метод
   сервиса, который в `make` собирает свои зависимости (до десятка сервисов). Hazel держит сценарии
   в обработчиках RPC и в обычных функциях. Бот команды Effect делает фичу слоем без тега. [Факт]
5. **Критерий «когда сервис» явно написан только у t3code и у самого Effect.** t3code: «серверная
   возможность — метод сервиса», потому что её зовут из нескольких мест (WebSocket, MCP, крон,
   CLI). Effect: «Prefer using services», методы сервиса без зависимостей в `R`. Правила
   «сервис только для порта во внешний мир», как в нашем прошлом исследовании, нет ни у кого. [Факт]
6. **Тесты.** Репозиторий тестируют на настоящей базе в памяти (SQLite), а сценарий — с настоящим
   репозиторием и подделками остальных сервисов через `Layer.mock` / `Layer.succeed`. [Факт]

Что это значит для нас — в разделе [«Как это ложится на наш код»](#как-это-ложится-на-наш-код).

## Какие приложения и почему они

| Приложение | Что это | Effect | Стек данных | Коммит |
| --- | --- | --- | --- | --- |
| [t3code](https://github.com/pingdotgg/t3code) | Десктоп- и веб-клиент для кодинг-агентов (Theo, ping.gg) | 4 (beta 84) | SQLite, `effect/sql` | `77dec7d` 2026-12-10 |
| [opencode](https://github.com/sst/opencode) | Кодинг-агент в терминале (SST) | 4.1.0 | SQLite, **drizzle** через свою обёртку Effect | `e160cfd` 2026-12-10 |
| [Hazel](https://github.com/HazelChat/hazel) | Чат для команд, Cloudflare Workers + Durable Objects | 4.2.0 | SQLite/D1, `effect-orm` | `ce6b614` 2026-12-03 |
| [Cap](https://github.com/CapSoftware/Cap) | Запись экрана, **Next.js на Vercel** | 3.22 | MySQL, **drizzle** | `e0eb62d` 2026-12-10 |
| [discord-bot](https://github.com/Effect-TS/discord-bot) | Бот Discord-сервера Effect, пишет команда Effect (Tim Smart) | 4.1.0 | без базы | `98c199e` 2026-10-29 |

Почему эти: все пять — работающие продукты, а не библиотеки или шаблоны; у четырёх Effect 4, как
у нас. Два ближе всего к нам по стеку: opencode (drizzle + Effect 4) и Cap (Next.js на Vercel +
drizzle). Шаблон `lucas-barake/effect-monorepo` смотрел, но не включил: он на Effect 3 и с мая
2025 не обновлялся.

Сколько у них сервисов и свободных функций (подсчёт `grep` по серверному коду без тестов; функция —
это `export const x = Effect.fn(...)` на уровне модуля): [Факт]

| Приложение | Сервисов (`Context.Service` / `Effect.Service`) | Свободных `Effect.fn` |
| --- | --- | --- |
| t3code `apps/server` | 248 | 348 |
| opencode `packages/core` | 133 | 113 |
| Hazel backend + `backend-core` + `db` | 91 | 210 |
| Cap `packages/web-backend` | 26 | 0 |
| discord-bot | 11 (+12 фич-слоёв без тега) | 0 |

[Вывод] Даже в самых «сервисных» проектах свободных функций с эффектами столько же или больше,
чем сервисов. Вопрос не «всё сервисы или всё функции», а «что именно идёт в сервис».

## Что говорит сам Effect

**Официальный `AGENTS.md` в пакете `effect@4.1.4`** (лежит в `node_modules/effect/AGENTS.md`,
строка 124): [Факт]

> Effect services are the most common way to structure Effect code. Prefer using services to
> encapsulate behaviour over other approaches, as it ensures that your code is modular, testable,
> and maintainable.

**Пример работы с SQL из того же пакета** (`ai-docs/src/40_sql/10_basics.ts`, строки 83–90):
доступ к таблице завёрнут в сервис `Groups`, «so the rest of the application depends on `Groups`
instead of the database directly». [Факт]

```ts
// Wrap data access in a service, so the rest of the application depends on
// `Groups` instead of the database directly.
export class Groups extends Context.Service<Groups, {
  create(name: string, slug: string): Effect.Effect<Group>
  findById(id: GroupId): Effect.Effect<Group, GroupNotFound>
  readonly list: Effect.Effect<Array<Group>>
}>()("app/Groups") {
  static readonly layer = Layer.effect(Groups, Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    // ...
  }))
}
```

**Пример тестов из того же пакета** (`ai-docs/src/09_testing/20_layer-tests.ts`): `TodoRepo`
(репозиторий) и `TodoService` (сценарий поверх репозитория) — два сервиса; у сценария слой
`layerNoDeps`, в тесте ему подставляют `TodoRepo.layerTest`. [Факт]

**Effect Solutions** (Kit Langton, команда Effect,
[services-and-layers](https://effect-solutions.pages.dev/services-and-layers/)): [Факт]

> Service methods should have no dependencies (R = never). Dependencies are handled via Layer
> composition, not through method signatures.

**Языковой сервис Effect** ([Effect-TS/language-service](https://github.com/Effect-TS/language-service))
имеет диагностику `leakingRequirements`: «Detects implementation services leaked in service
methods». То есть если метод сервиса требует в `R` то, что должен был взять слой, редактор
подсказывает. [Факт]

[Вывод] Позиция Effect однозначна: сервис — способ по умолчанию, репозиторий — тоже сервис,
методы сервиса без `R`. Документация не говорит, что функция с `yield* Db` — ошибка, но и не
предлагает так делать.

## 1. t3code

### Правило, записанное в репозитории

У t3code есть отдельный документ про сервисы
([`docs/internals/02_effect-services.md`](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/docs/internals/02_effect-services.md))
и такой же чек для ИИ-ревью PR
([`.macroscope/check-run-agents/effect-service-conventions.md`](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/.macroscope/check-run-agents/effect-service-conventions.md)).
Главное оттуда: [Факт]

> Server features are Effect services. […] A server capability is a method on a service in its
> domain folder (`project/`, `workspace/`, `git/`, `provider/`, ...). Extend the service that
> already owns the domain; add a new one only when none does.

> The reason is reach. Users trigger a capability from the WebSocket, agents reach it through MCP
> tools, and scheduled tasks and the CLI run it too. Logic written into one handler is missing
> from the others, and testing it needs a socket. Plain functions for pure work (a slug, an SVG, a
> message) are fine next to the service; the capability itself is the method.

Из чека ревью (строка 37):

> Flag a new exported free function that does a server capability's effectful work (filesystem,
> Git, processes, persisted state) and is called from a handler, when it should be a service
> method. Plain functions for pure work (formatting, naming, parsing) are fine.

И про зависимости (строка 77 документа):

> **Dependencies** come from the environment (`yield* FileSystem.FileSystem`), never as parameters
> to `make` […]. Tests may pass service instances directly.

Простыми словами: **критерий t3code — «кто это зовёт»**. Если действие с эффектами (база, файлы,
git) нужно хоть одной точке входа, это метод сервиса своего домена. Новый сервис — только когда
нет сервиса, которому домен уже принадлежит.

### Доступ к базе — сервис-репозиторий

[`persistence/PullRequestFilesViewed.ts`, строки 45–96](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/apps/server/src/persistence/PullRequestFilesViewed.ts#L45-L96)
(сокращено): [Факт]

```ts
export class PullRequestFilesViewedRepository extends Context.Service<
  PullRequestFilesViewedRepository,
  {
    readonly list: (input: PullRequestFilesViewedScope)
      => Effect.Effect<PullRequestFilesViewedPage, PullRequestFilesViewedRepositoryError>;
    readonly set: (input: SetPullRequestFilesViewedInput)
      => Effect.Effect<void, PullRequestFilesViewedRepositoryError>;
  }
>()("t3/persistence/PullRequestFilesViewed/PullRequestFilesViewedRepository") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const listRows = SqlSchema.findAll({ /* SELECT … FROM pull_request_files_viewed … */ });

  return PullRequestFilesViewedRepository.of({
    list: Effect.fn("PullRequestFilesViewedRepository.list")(function (input) {
      return listRows(input).pipe(/* … */);
    }),
    set: Effect.fn("PullRequestFilesViewedRepository.set")(function (input) {
      return sql.withTransaction(/* INSERT … ON CONFLICT … / DELETE … */);
    }),
  });
});

export const layer = Layer.effect(PullRequestFilesViewedRepository, make);
```

Таких модулей в `apps/server/src/persistence/` около двадцати: по одному на таблицу или группу
таблиц.

### Сценарий — метод большого доменного сервиса

`PullRequestService` — один сервис на весь домен pull request'ов, 5006 строк. Его `make` берёт
десяток зависимостей, в том числе репозиторий выше
([`pullRequest/PullRequestService.ts`, строки 861–872](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/apps/server/src/pullRequest/PullRequestService.ts#L861-L872)): [Факт]

```ts
const registry = yield* PullRequestProviderRegistry.PullRequestProviderRegistry;
const serverSettings = yield* ServerSettings.ServerSettingsService;
const projects = yield* ProjectService.ProjectService;
const repositoryIdentities = yield* RepositoryIdentityResolver.RepositoryIdentityResolver;
const sourceControlProviders = yield* SourceControlProviderRegistry.SourceControlProviderRegistry;
const rateLimits = yield* SourceControlRateLimit.SourceControlRateLimit;
const filesViewedStore = yield* PullRequestFilesViewed.PullRequestFilesViewedRepository;
const readCache = yield* PullRequestReadCache.PullRequestReadCache;
const clock = yield* Clock.Clock;
```

### Но и функция с `yield* SqlClient` у них есть — как у нас

[`pullRequest/linkedThreads.ts`, строки 24–28](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/apps/server/src/pullRequest/linkedThreads.ts#L24-L28): [Факт]

```ts
export const listLinkedPullRequestThreads = Effect.fn("listLinkedPullRequestThreads")(
  function* (input: ThreadPullRequestKey) {
    const key = normalizeThreadPullRequestKey(input);
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ /* … */ }>`SELECT … FROM orchestration_v2_projection_threads …`;
```

И обработчик WebSocket подставляет ей клиента из замыкания — **тот же приём
`Effect.provideService`, что в нашем `BoardPipeline.run`**
([`ws.ts`, строки 3789–3797](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/apps/server/src/ws.ts#L3789-L3797)): [Факт]

```ts
[WS_METHODS.pullRequestsLinkedThreads]: (input) =>
  resolvePullRequestSyncKey(input).pipe(
    Effect.flatMap((key) =>
      key === null
        ? Effect.succeed({ threads: [] })
        : listLinkedPullRequestThreads(key).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
          ),
    ),
  ),
```

Кроме неё в `apps/server/src` ещё 348 свободных `Effect.fn`, многие берут из контекста
`FileSystem`, `Path`, `ChildProcessSpawner` (например
[`persistence/initializeV2Database.ts`, строка 47](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/apps/server/src/persistence/initializeV2Database.ts#L47)). [Факт]

[Вывод] По их же правилу (чек ревью, строка 36: «Existing inline handlers are legacy») вызов
`listLinkedPullRequestThreads` прямо из обработчика — старый код, новый так писать не дадут. А
функции с `FileSystem`/`Path` внутри модуля, которые зовёт только метод сервиса, правило не
трогает: оно про то, что видит точка входа.

### Тесты

Документ [`15_testing.md`](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/docs/internals/15_testing.md)
и строка 90 документа о сервисах: «Tests exercise behavior through the service, with test layers
only for external dependencies. Don't mock the logic under test.» [Факт]

На практике — тест `PullRequestService` собирает настоящий репозиторий на SQLite в памяти и
подделки остальных сервисов
([`PullRequestService.test.ts`, строки 214–253](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/apps/server/src/pullRequest/PullRequestService.test.ts#L214-L253), сокращено): [Факт]

```ts
Layer.build(
  Layer.mergeAll(
    Layer.mock(ServerSettingsService.ServerSettingsService)({
      getSettings: Effect.succeed(input.settings ?? DEFAULT_SERVER_SETTINGS),
    }),
    Layer.mock(ProjectService.ProjectService)({
      listShells: (options) => Effect.sync(() => /* … */),
      getShell: (projectId) => Effect.sync(() => /* … */),
    }),
    SourceControlRateLimit.layer,
    PullRequestFilesViewed.layer.pipe(Layer.provide(SqlitePersistence.layerMemory)),
    // …
  ),
)
```

## 2. opencode

### Правило

В корневом [`AGENTS.md`](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/AGENTS.md)
о сервисах почти ничего, только две строки: [Факт]

> In Effect generators, bind services to named variables before calling methods. (стр. 69)

> Do not return `Effect` from helpers unless they actually perform effectful work. Synchronous
> parsing, validation, and option building should stay synchronous. (стр. 154)

[Вывод] Явного критерия «когда сервис» у opencode нет — его видно только по коду.

### Каждый модуль домена — сервис

В `packages/core/src` 133 сервиса; у каждого модуля одинаковая форма: `Interface`, `class Service`,
`layer`. Ближе всего к нам — `KV`: сервис над одной таблицей, на drizzle, как у нас
([`kv.ts`, строки 27–71](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/packages/core/src/kv.ts#L27-L71), сокращено): [Факт]

```ts
export interface Interface {
  readonly get: (key: string) => Effect.Effect<Value | undefined>
  readonly set: (key: string, value: Value) => Effect.Effect<void>
  readonly remove: (key: string) => Effect.Effect<void>
  readonly scan: (options: ScanOptions) => Effect.Effect<ScanResult>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/KV") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    return Service.of({
      get: Effect.fn("KV.get")(function* (key) {
        return (yield* db.select({ value: KVTable.value }).from(KVTable)
          .where(eq(KVTable.key, key)).get().pipe(Effect.orDie))?.value
      }),
      set: Effect.fn("KV.set")(function* (key, value) {
        yield* db.insert(KVTable).values({ key, value })
          .onConflictDoUpdate({ target: KVTable.key, set: { value, time_updated: Date.now() } })
          .run().pipe(Effect.orDie)
      }),
      // …
    })
  }),
)
```

`Database.Service` у них — `{ db }`, где `db` — drizzle, обёрнутый в Effect
([`database/database.ts`, строки 13–26](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/packages/core/src/database/database.ts#L13-L26)).
Это то же самое, что наш `Db` на `drizzle-orm/effect-postgres`. [Факт]

### Запросы для транзакций — функции, базу им передают аргументом

У сервиса `SessionInbox` рядом с классом лежат экспортируемые функции-запросы, и **клиента базы
они получают параметром**
([`session/inbox.ts`, строки 33 и 109–114](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/packages/core/src/session/inbox.ts#L109-L114)): [Факт]

```ts
type DatabaseService = Database.Interface["db"]

export const find = Effect.fn("SessionInbox.find")(function* (db: DatabaseService, id: SessionMessage.ID) {
  const row = yield* db.select().from(SessionInboxTable).where(eq(SessionInboxTable.id, id)).get().pipe(Effect.orDie)
  if (row === undefined) return undefined
  const [hydrated] = yield* SessionBlob.hydrateInbox(db, [row])
  return hydrated && fromRow(hydrated)
})
```

Сервис зовёт их со своим `db`
([строки 162–166 и 185](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/packages/core/src/session/inbox.ts#L162-L185)),
а проектор событий — с транзакцией
([`session/projector.ts`, строка 1101](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/packages/core/src/session/projector.ts#L1101)):
`yield* SessionInbox.projectAdmitted(db, { … })`. Параметр `db: DatabaseService` встречается в
`packages/core/src` 184 раза. [Факт]

[Вывод] Причина видна по проектору: в drizzle транзакция — отдельный объект `tx`, и чтобы одна
функция работала и в транзакции, и вне её, opencode передаёт клиента явно. У нас эту задачу решает
`yield* Db` из контекста (прошлое исследование проверило: функции с `yield* Db` сами попадают в
`db.transaction`), поэтому нам такой приём не нужен.

### Тесты

Чистую логику выносят в отдельные функции и тестируют без Effect: например правила очереди
входящих в `test/session-inbox-plan.test.ts`. `Database.layer()` по умолчанию поднимает SQLite в
памяти (`{ path: ":memory:" }`,
[строка 65](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/packages/core/src/database/database.ts#L65)),
поэтому сервисы с базой тестируют на настоящей базе. [Факт]

## 3. Hazel

### Репозиторий на каждую таблицу

25 репозиториев в
[`packages/backend-core/src/repositories`](https://github.com/HazelChat/hazel/tree/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/packages/backend-core/src/repositories).
Базовый CRUD даёт общая фабрика `Repository.makeRepository`, особые запросы дописывают рядом
([`channel-member-repo.ts`, строки 7–89](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/packages/backend-core/src/repositories/channel-member-repo.ts#L7-L89), сокращено): [Факт]

```ts
export class ChannelMemberRepo extends Context.Service<ChannelMemberRepo>()("ChannelMemberRepo", {
  make: Effect.gen(function* () {
    const baseRepo = yield* Repository.makeRepository(
      schema.channelMembersTable,
      { insert: ChannelMember.Insert, update: ChannelMember.Update },
      { idColumn: "id", name: "ChannelMember" },
    )
    const db = yield* Database.Database

    const findByChannelAndUser = (channelId: ChannelId, userId: UserId) =>
      db.first(
        SQLite.from(schema.channelMembersTable)
          .select()
          .where(($) => [$.channelId.eq(channelId), $.userId.eq(userId), $.deletedAt.isNull()])
          .limit(1),
      )

    return { ...baseRepo, findByChannelAndUser, findExistingSingleDmChannel }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}
```

Все репозитории собраны в один слой `RepoLive`
([`app-services.ts`, строки 64–90](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/apps/backend/src/app-services.ts#L64-L90)). [Факт]

### Сценарий — в обработчике RPC, и тут же запросы мимо репозитория

Обработчики RPC — слой, который в `make` берёт репозитории, политики и сам `Database`. Часть
запросов идёт через репозиторий, часть написана прямо в обработчике
([`rpc/handlers/channel-members.ts`, строки 23–46 и 92–105](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/apps/backend/src/rpc/handlers/channel-members.ts#L23-L46)): [Факт]

```ts
export const ChannelMemberRpcLive = ChannelMemberRpcs.toLayer(
  Effect.gen(function* () {
    const db = yield* Database.Database
    const channelMemberPolicy = yield* ChannelMemberPolicy
    const channelMemberRepo = yield* ChannelMemberRepo
    const channelRepo = yield* ChannelRepo

    const requireMember = (userId: UserId, detail: string) =>
      Effect.gen(function* () {
        const member = yield* db.first(
          SQLite.from(schema.organizationMembersTable).select("id")
            .where(($) => [$.userId.eq(userId), $.deletedAt.isNull()]).limit(1),
        )
        // …
      })

    return {
      "channelMember.create": (payload) =>
        db.transaction(Effect.gen(function* () {
          yield* channelMemberPolicy.canCreate(payload.channelId)
          const existing = yield* channelMemberRepo.findByChannelAndUser(payload.channelId, user.id)
          // …
        })),
    }
  }),
)
```

### Код Durable Objects — функции, которые берут базу из контекста

Код внутри Durable Objects (`apps/backend/src/worker/objects/`) написан свободными `Effect.fn`
— 210 штук в бэкенде. Базу они берут из контекста, как наши `listEnabledBoards` и
`upsertBoardRawJobs`
([`worker/objects/org/message-search.ts`, строки 299–303](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/apps/backend/src/worker/objects/org/message-search.ts#L299-L303)): [Факт]

```ts
export const dropMountedSearch = Effect.fn("OrgObject.dropMountedSearch")(function* (channelId: ChannelId) {
  if (!(yield* searchAvailable)) return
  const db = yield* Database.Database
  yield* db.run(SQLite.deleteFrom(schema.messageSearchTable).where(($) => [$.channelId.eq(channelId)]))
})
```

Функции побольше комбинируют базу и сервисы
([`channel-access.ts`, строки 290–298](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/apps/backend/src/worker/objects/org/channel-access.ts#L290-L298)):
`syncMemberAccess` делает `yield* ChannelAccessSyncService` и зовёт `accessOf`, которая читает
`Database.Database`. [Факт]

[Вывод] У каждого Durable Object своя SQLite-база, её подставляет хост объекта
([`worker/objects/handlers.ts`, строки 24–38](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/apps/backend/src/worker/objects/handlers.ts#L24-L38)).
Когда база меняется от вызова к вызову, функции с базой из контекста естественнее, чем сервис,
который захватил одного клиента в `make`. Явного объяснения в репозитории нет.

### Тесты

Сервисы тестируют на настоящих слоях поверх базы в памяти, внешнее (почту) подменяют
`Layer.succeed`
([`services/invitations.test.ts`, строки 47–75](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/apps/backend/src/services/invitations.test.ts#L47-L75)): [Факт]

```ts
const CaptureMailer = Layer.succeed(InviteMailer, {
  send: (invite) => Effect.sync(() => void sent.push(invite)),
})

Effect.provide(
  Invitations.layer.pipe(
    Layer.provideMerge(Directory.layerDatabase),
    Layer.provideMerge(CaptureMailer),
    // …
  ),
)
```

`CLAUDE.md` Hazel: «objects and repositories run on in-memory node SQLite». [Факт]

## 4. Cap — ближе всех к нам по стеку

Next.js на Vercel, drizzle, Effect 3. Бэкенд в пакете
[`packages/web-backend`](https://github.com/CapSoftware/Cap/tree/e0eb62df02bb07dc79df717c82530e25f23a8d3d/packages/web-backend/src).

### Папка на домен: Repo, Policy, сервис, Rpcs

```
Folders/
  FoldersRepo.ts     — запросы к таблице, сервис
  FoldersPolicy.ts   — проверки прав, сервис
  index.ts           — сервис Folders: сценарии create/update/delete
  FoldersRpcs.ts     — обработчики RPC: вызвать метод, перевести ошибки
```

`Database` — сервис с одним методом `use`, который оборачивает drizzle-промис
([`Database.ts`](https://github.com/CapSoftware/Cap/blob/e0eb62df02bb07dc79df717c82530e25f23a8d3d/packages/web-backend/src/Database.ts)): [Факт]

```ts
export class Database extends Effect.Service<Database>()("Database", {
  effect: Effect.gen(function* () {
    return {
      use: <T>(cb: (_: DbClient) => Promise<T>) =>
        Effect.tryPromise({ try: () => cb(db()), catch: (cause) => new DatabaseError({ cause }) }),
    };
  }),
}) {}
```

Сценарий-сервис берёт репозиторий, политику и базу, и тоже пишет запросы сам, мимо репозитория
([`Folders/index.ts`, строки 19–50](https://github.com/CapSoftware/Cap/blob/e0eb62df02bb07dc79df717c82530e25f23a8d3d/packages/web-backend/src/Folders/index.ts#L19-L50)): [Факт]

```ts
// @effect-diagnostics-next-line leakingRequirements:off
export class Folders extends Effect.Service<Folders>()("Folders", {
  effect: Effect.gen(function* () {
    const db = yield* Database;
    const policy = yield* FoldersPolicy;
    const repo = yield* FoldersRepo;

    const requireOwnerPro = (organizationId: Organisation.OrganisationId) =>
      Effect.gen(function* () {
        const [owner] = yield* db.use((db) => db.select({ /* … */ }).from(Db.organizations) /* … */);
        // …
      });
```

Обратите внимание на первую строку: **Cap выключил диагностику `leakingRequirements`**.
Внутренняя функция `deleteFolder` объявлена с типом `Effect.Effect<void, DatabaseError, Database>`
([строка 57](https://github.com/CapSoftware/Cap/blob/e0eb62df02bb07dc79df717c82530e25f23a8d3d/packages/web-backend/src/Folders/index.ts#L57)),
и `Database` протекает в `R` метода `delete`. Им это не мешает: у приложения **один общий
`ManagedRuntime`**, где `Database` есть всегда
([`apps/web/lib/server.ts`, строки 43–65](https://github.com/CapSoftware/Cap/blob/e0eb62df02bb07dc79df717c82530e25f23a8d3d/apps/web/lib/server.ts#L43-L65)): [Факт]

```ts
export const Dependencies = Layer.mergeAll(
  S3Buckets.Default, Storage.Default, Videos.Default, VideosPolicy.Default, VideosRepo.Default,
  Folders.Default, Spaces.Default, Users.Default, Organisations.Default, /* … */
).pipe(Layer.provideMerge(Layer.mergeAll(Database.Default, FetchHttpClient.layer)));

// purposefully not exposed
const EffectRuntime = ManagedRuntime.make(Dependencies);
```

### Effect — не везде

В `apps/web` 261 файл ходит в базу напрямую через `await db()` без Effect, 206 файлов зовут
`runPromise`. Кроны — обычные async-функции, Effect только снаружи: проверка `CRON_SECRET` и
`Effect.tryPromise(() => purgeDeletedDeveloperVideos())`
([`app/api/cron/developer-video-purge/route.ts`](https://github.com/CapSoftware/Cap/blob/e0eb62df02bb07dc79df717c82530e25f23a8d3d/apps/web/app/api/cron/developer-video-purge/route.ts)). [Факт]

[Вывод] Cap переводит на Effect постепенно, и в Effect-части держит схему
«Repo + Policy + сервис сценариев». Для нас интересны две вещи: на Vercel у них один рантайм на
всё приложение, и утечку `Database` в `R` они осознанно разрешили.

## 5. discord-bot команды Effect

Небольшое приложение, но его пишут авторы Effect. [Факт]

- **Порты — сервисы.** `Github` оборачивает Octokit
  ([`Github.ts`, строки 38–67](https://github.com/Effect-TS/discord-bot/blob/98c199edeb3111634c54a33b4b4015212501f629/packages/discord-bot/src/Github.ts#L38-L67)),
  `ChannelsCache`, `Messages` — тоже сервисы.
- **Фича — слой без тега.** `Issueifier` (сделать issue из треда Discord) — это
  `make`, который берёт `DiscordREST`, `Github`, `Messages`, регистрирует обработчики и ничего
  наружу не отдаёт
  ([`Issueifier.ts`, строки 34–47 и 201–207](https://github.com/Effect-TS/discord-bot/blob/98c199edeb3111634c54a33b4b4015212501f629/packages/discord-bot/src/Issueifier.ts#L201-L207)):

```ts
const make = Effect.gen(function* () {
  const rest = yield* DiscordREST
  const channels = yield* ChannelsCache
  const messages = yield* Messages
  const github = yield* Github
  const createGithubIssue = github.wrap((_) => _.issues.create)
  const createIssue = Effect.fn("Issueifier.createIssue")(function* (channel, repo) { /* … */ })
  // …регистрирует команду в InteractionsRegistry
})

export const IssueifierLive = Layer.effectDiscard(make).pipe(
  Layer.provide(OpenAiLive),
  Layer.provide(ChannelsCache.layer),
  Layer.provide(Messages.layer),
  Layer.provide(Github.layer),
)
```

- `main.ts` просто сливает все фичи в один слой и запускает его `Layer.launch`. [Факт]
- В `AGENTS.md` бота одна инструкция про Effect: читать `node_modules/effect/AGENTS.md`
  полностью — то есть официальное «Prefer using services». [Факт]

[Вывод] Это форма для долгоживущего процесса (бот слушает события). У нас точки входа — запросы
к роутам Next, слой-без-тега нам не подходит. Может пригодиться, если домен Telegram будет
отдельным процессом, который слушает каналы.

## Сводка

| | t3code | opencode | Hazel | Cap | discord-bot |
| --- | --- | --- | --- | --- | --- |
| Внешний мир (HTTP, git, модель) | сервис | сервис | сервис | сервис | сервис |
| Чистая логика | функция | функция | функция | функция | функция |
| Запросы к базе | сервис `XxxRepository`; изредка функция с `yield* SqlClient` | сервис домена; функции с `db` аргументом для транзакций | сервис `XxxRepo` на таблицу; в Durable Objects — функции с `yield* Database` | сервис `XxxRepo` + запросы прямо в сервисе сценариев | базы нет |
| Сценарий | метод доменного сервиса | метод доменного сервиса | обработчик RPC и свободные функции | метод сервиса `Folders`, `Videos` | слой без тега |
| `R` у методов сервиса | `never` (правило) | `never` | `never` у репозиториев | протекает `Database`, диагностика выключена | `never` |
| Рантайм | один на сервер | один на процесс | на Durable Object | один `ManagedRuntime` на всё Next-приложение | `Layer.launch` |
| Тест сценария | настоящий репозиторий на SQLite в памяти + `Layer.mock` остального | настоящие слои на SQLite в памяти | настоящие слои на SQLite в памяти + `Layer.succeed` для почты | — | — |
| Критерий «когда сервис» записан | да: «capability = метод сервиса, причина — reach» | нет | нет | нет | нет (отсылка к Effect: «Prefer services») |

## Как понимают, что нужен сервис

Собрал всё, что источники говорят прямо, и что видно по коду.

**Сказано прямо** [Факт]:

1. **Несколько точек входа зовут одно действие** → метод сервиса (t3code, «The reason is reach»).
2. **Домен уже имеет сервис** → новый метод туда, а не новый сервис (t3code, «Extend the service
   that already owns the domain»).
3. **Хотим, чтобы остальной код зависел от `Groups`, а не от базы** → репозиторий-сервис
   (пример SQL в пакете `effect`).
4. **По умолчанию — сервис**, ради модульности и тестов (`effect/AGENTS.md`).
5. **Чистая работа — функция, и без `Effect`**, если эффекта нет (t3code, opencode).

**Видно по коду** [Вывод]:

6. **Внешняя система** — всегда сервис, даже в маленьком боте.
7. **Состояние или ресурс на время жизни процесса** (кеш, мьютексы, очереди событий, PubSub) —
   сервис: `make` создаёт его один раз. Например `SessionInbox` в opencode держит
   `KeyedMutex`, `PullRequestService` в t3code — `PubSub` и кеш.
8. **Ресурс меняется от вызова к вызову** (база Durable Object в Hazel, транзакция в opencode) —
   функции, которые берут его из контекста или аргументом.
9. Сервис, который хотят подменить в тесте сценария, — сервис. В тестах t3code и Hazel подменяют
   именно сервисы (`Layer.mock`, `Layer.succeed`), функции никто не подменяет.

## Как это ложится на наш код

Наш код сейчас (PR #32, ветка `claude/issue-31`): `BoardFetcher` — сервис-порт;
`listEnabledBoards` и `upsertBoardRawJobs` — функции с `yield* Db`; `BoardPipeline` — сервис,
чей метод `run` подставляет `Db` через `Effect.provideService(Db, db)`.

```ts
// packages/api-boards/src/board-pipeline.ts (сейчас)
export class BoardPipeline extends Context.Service<BoardPipeline>()(
  '@job-market/api-boards/BoardPipeline',
  {
    make: Effect.gen(function* () {
      const fetcher = yield* BoardFetcher;
      const db = yield* Db;

      const run = Effect.fn('BoardPipeline.run')(
        function* () {
          const enabledBoards = yield* listEnabledBoards();
          const savedPerBoard = yield* Effect.forEach(
            enabledBoards,
            Effect.fn('BoardPipeline.runBoard')(function* (board) {
              const boardJobs = yield* fetcher.fetchJobs(board);
              yield* upsertBoardRawJobs(board.id, boardJobs);
              return boardJobs.length;
            }),
          );
          return { boards: enabledBoards.length, jobs: savedPerBoard.reduce((s, n) => s + n, 0) };
        },
        Effect.provideService(Db, db),
      );

      return { run };
    }),
  },
) { /* layerWithoutDependencies, layer */ }
```

Ниже — как этот же код выглядел бы по каждому из найденных подходов.

### Подход А. Репозиторий домена — сервис (t3code, opencode, Effect docs)

Запросы домена переезжают в сервис `BoardStore`. Название совпадает с тем, что уже есть в
архитектуре: `VacancyStore` в `@job-market/vacancies` задуман именно так.

```ts
// packages/api-boards/src/board-store.ts
export class BoardStore extends Context.Service<BoardStore>()(
  '@job-market/api-boards/BoardStore',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;

      const listEnabledBoards = Effect.fn('BoardStore.listEnabledBoards')(function* () {
        return yield* db
          .select({ id: boards.id, provider: boards.provider, url: boards.url })
          .from(boards)
          .where(eq(boards.enabled, true))
          .orderBy(boards.createdAt, boards.id);
      });

      const upsertRawJobs = Effect.fn('BoardStore.upsertRawJobs')(function* (
        boardId: string,
        jobs: readonly BoardJob[],
      ) {
        if (jobs.length === 0) return;
        yield* db.insert(rawJobs).values(jobs.map((job) => toRawJobRow(boardId, job)))
          .onConflictDoUpdate({ /* как сейчас */ });
      });

      return { listEnabledBoards, upsertRawJobs };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make).pipe(Layer.provide(Db.layer));
}
```

```ts
// packages/api-boards/src/board-pipeline.ts
export class BoardPipeline extends Context.Service<BoardPipeline>()(
  '@job-market/api-boards/BoardPipeline',
  {
    make: Effect.gen(function* () {
      const fetcher = yield* BoardFetcher;
      const store = yield* BoardStore;

      const run = Effect.fn('BoardPipeline.run')(function* () {
        const enabledBoards = yield* store.listEnabledBoards();
        const savedPerBoard = yield* Effect.forEach(
          enabledBoards,
          Effect.fn('BoardPipeline.runBoard')(function* (board) {
            const boardJobs = yield* fetcher.fetchJobs(board);
            yield* store.upsertRawJobs(board.id, boardJobs);
            return boardJobs.length;
          }),
        );
        return { boards: enabledBoards.length, jobs: savedPerBoard.reduce((s, n) => s + n, 0) };
      });

      return { run };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide([BoardFetcher.layer, BoardStore.layer]),
  );
}
```

Тесту пайплайна больше не нужна база: репозиторий подменяется, как в t3code.

```ts
const store = Layer.mock(BoardStore)({
  listEnabledBoards: () => Effect.succeed([greenhouseBoard]),
  upsertRawJobs: (boardId, jobs) => Effect.sync(() => void saved.push({ boardId, jobs })),
});
const fetcher = Layer.succeed(BoardFetcher, BoardFetcher.of({ fetchJobs: () => Effect.succeed(jobs) }));

await Effect.runPromise(
  Effect.gen(function* () {
    return yield* (yield* BoardPipeline).run();
  }).pipe(Effect.provide(Layer.effect(BoardPipeline, BoardPipeline.make).pipe(Layer.provide([store, fetcher])))),
);
```

А `BoardStore` тестируется отдельно на тестовой базе: upsert по нашему ключу, выбор только
включённых досок.

Что меняется:

- Пропадает `Effect.provideService(Db, db)`: метод видит только `store` и `fetcher`, `R = never`
  без приёмов.
- Пайплайн тестируется без Postgres; база нужна только тестам `BoardStore`.
- Транзакция между двумя методами `BoardStore` (если понадобится, например сверка + итог опроса)
  — `db.transaction` внутри одного метода стора или метод стора, который делает обе записи.
  [Вывод] Наш `Db` — drizzle на `@effect/sql`, и вложенные `yield* Db` попадают в транзакцию; методы
  стора, которые взяли `db` в `make`, нужно проверить отдельно, прежде чем полагаться на это.
- Правило в `AGENTS.md` «сервис только по причине» пришлось бы переписать: появляется причина
  «запросы домена».

### Подход Б. Репозиторий на каждую таблицу + сервис сценариев (Hazel, Cap)

То же, что А, но сторы режутся по таблицам: `BoardsRepo` (`boards`) и `RawJobsRepo` (`raw_jobs`),
а `BoardPipeline` берёт оба. Иногда пишут и общую фабрику CRUD, как `Repository.makeRepository` в
Hazel.

```ts
export class BoardsRepo extends Context.Service<BoardsRepo>()('@job-market/api-boards/BoardsRepo', {
  make: Effect.gen(function* () {
    const db = yield* Db;
    return {
      listEnabled: Effect.fn('BoardsRepo.listEnabled')(function* () { /* SELECT … FROM boards */ }),
    };
  }),
}) { static readonly layer = Layer.effect(this, this.make).pipe(Layer.provide(Db.layer)); }

export class RawJobsRepo extends Context.Service<RawJobsRepo>()('@job-market/api-boards/RawJobsRepo', {
  make: Effect.gen(function* () {
    const db = yield* Db;
    return {
      upsertForBoard: Effect.fn('RawJobsRepo.upsertForBoard')(function* (boardId: string, jobs: readonly BoardJob[]) {
        /* INSERT … ON CONFLICT (board_id, external_id) */
      }),
    };
  }),
}) { static readonly layer = Layer.effect(this, this.make).pipe(Layer.provide(Db.layer)); }
```

[Вывод] У нас пока две таблицы на домен и по одному-два запроса на таблицу, поэтому разница с А
только в числе файлов. При этом и Hazel, и Cap в итоге пишут часть запросов мимо репозиториев,
прямо в сценарии (`requireMember`, `requireOwnerPro`): запрос на стыке двух таблиц не ложится ни
в один «табличный» репозиторий. Репозиторий на домен (А) этой проблемы не имеет.

### Подход В. Функции с `yield* Db`, метод подставляет `Db` (как у нас сейчас; t3code `ws.ts`, Hazel Durable Objects)

Это наш текущий код. В реальных приложениях он тоже встречается:

| Наш код | Их код |
| --- | --- |
| `listEnabledBoards` делает `yield* Db` | `listLinkedPullRequestThreads` делает `yield* SqlClient.SqlClient` (t3code), `dropMountedSearch` делает `yield* Database.Database` (Hazel) |
| `run` подставляет `Effect.provideService(Db, db)` | обработчик `ws.ts` подставляет `Effect.provideService(SqlClient.SqlClient, sql)` (t3code) |

Что важно знать про этот подход:

- t3code помечает такой вызов из обработчика как старый код: новое действие с базой, которое
  зовёт точка входа, должно быть методом сервиса. [Факт]
- В Hazel так написан код Durable Objects, а у каждого Durable Object своя база. [Факт; связь
  между этим — Вывод]
- Ни Effect, ни один из пяти проектов не предлагает такую форму как основную. [Факт]

### Подход Г. Сценарий — функция, `R` протекает, один рантайм (Cap)

```ts
export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const fetcher = yield* BoardFetcher;
  const enabledBoards = yield* listEnabledBoards();
  // …как сейчас, без provideService
}); // R = BoardFetcher | Db

// apps/web/src/runtime.ts
const runtime = runtimeFor(Layer.mergeAll(BoardFetcher.layer, Db.layer));
```

Это то, что прошлое исследование предлагало как «пайплайн — функция». Cap живёт так в проде на
Vercel, но с одним общим `ManagedRuntime` на всё приложение и выключенной диагностикой
`leakingRequirements`. У нас решено: своё `runtimeFor` на каждую точку входа, общего рантайма нет
— с этим подход совместим, рантайм просто перечисляет слои, которые нужны функции. [Факт про Cap;
совместимость — Вывод]

### Подход Д. Фича — слой без тега (discord-bot)

Не подходит: крон зовёт роут Next, и роуту нужен метод, который можно вызвать. Слой без тега
работает только в долгоживущем процессе. [Вывод]

### Подход Е. Клиент базы — аргументом (opencode)

```ts
export const listEnabledBoards = Effect.fn('listEnabledBoards')(function* (db: Db['Service']) {
  return yield* db.select(/* … */).from(boards).where(eq(boards.enabled, true));
});
// в make: const db = yield* Db; … listEnabledBoards(db)
```

opencode так делает, чтобы одна функция работала и с `db`, и с `tx`. Нам это не нужно (функции с
`yield* Db` уже попадают в транзакцию), и это прямо запрещено нашим `AGENTS.md`: «Клиенты и
сервисы аргументами не передаются». [Вывод]

## Что из этого следует для нас

[Вывод] Это моё мнение для обсуждения, `AGENTS.md` не менял.

1. **Порты как сервисы** (`BoardFetcher`, `RawJobExtractor`, очереди) — совпадаем со всеми.
2. **Чистые функции без Effect** (`toBoardJob`, `greenhouseBoardToken`, `diffBoardJobs`) —
   совпадаем со всеми.
3. **Запросы к базе** — тут мы в меньшинстве. Большинство (Effect docs, t3code, opencode, Hazel
   для репозиториев, Cap) держит их в сервисе-репозитории. Наш вариант — функции с `yield* Db` и
   `provideService` в методе — в реальном коде есть, но как старый код (t3code) или в особом
   окружении (Hazel Durable Objects).
4. **Самый близкий к мейнстриму и при этом маленький шаг** — подход А: один `XxxStore` на домен
   (`BoardStore`, `VacancyStore`), пайплайны — сервисы, порты — сервисы, остальное — функции.
   Он убирает `provideService`, даёт `R = never` без приёмов и тест пайплайна без базы.
5. **Если важнее меньше кода** — подход Г (пайплайн-функция и рантайм точки входа со всеми
   слоями). Так живёт Cap, но он идёт против `leakingRequirements` и против
   «Prefer using services».
6. Текущий подход В можно оставить, он работает. Но это наше собственное правило, и придётся
   объяснять его каждому новому участнику (и каждому ИИ-агенту, которого учили на документации
   Effect).

## Источники

- t3code: [`docs/internals/02_effect-services.md`](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/docs/internals/02_effect-services.md),
  [`.macroscope/check-run-agents/effect-service-conventions.md`](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/.macroscope/check-run-agents/effect-service-conventions.md),
  [`docs/internals/15_testing.md`](https://github.com/pingdotgg/t3code/blob/77dec7d02dddfebb4062656e91f1f55219e837c5/docs/internals/15_testing.md)
- opencode: [`AGENTS.md`](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/AGENTS.md),
  [`packages/util/docs/layer-node.md`](https://github.com/sst/opencode/blob/e160cfd4488c3f75e425267d35228d0c5f1e4340/packages/util/docs/layer-node.md)
- Hazel: [`CLAUDE.md`](https://github.com/HazelChat/hazel/blob/ce6b61463f73bb56c975c0ce38c9f19f7b030ea7/CLAUDE.md)
- Cap: [`AGENTS.md`](https://github.com/CapSoftware/Cap/blob/e0eb62df02bb07dc79df717c82530e25f23a8d3d/AGENTS.md), раздел «Effect Usage»
- discord-bot: [`AGENTS.md`](https://github.com/Effect-TS/discord-bot/blob/98c199edeb3111634c54a33b4b4015212501f629/AGENTS.md)
- Effect: `node_modules/effect/AGENTS.md` и `node_modules/effect/ai-docs/src/40_sql/10_basics.ts`,
  `ai-docs/src/09_testing/20_layer-tests.ts` (пакет `effect@4.1.4`)
- [Effect Solutions — Services and layers](https://effect-solutions.pages.dev/services-and-layers/)
- [Effect docs v4 — Managing Services](https://effect.website/docs/v4/requirements-management/services.md)
- [Effect language service — диагностика `leakingRequirements`](https://github.com/Effect-TS/language-service)
- Прошлое исследование: `docs/research/effect-guidelines.md` (PR #36)
