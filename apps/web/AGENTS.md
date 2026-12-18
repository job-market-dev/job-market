# `@job-market/web`

Next.js-приложение: страницы, кроны и потребитель очереди. Что делает каждая точка входа — страницы фич в [`docs/architecture/features`](../../docs/architecture/features).

## Границы

- **Точка входа — `Effect.fn`, которую запускает `runEffect` со своим рантаймом** (`runtimeFor(layer)` в `src/runtime.ts`): рантаймы делят один `MemoMap`, а значит один пул `Db`.
- **Запросы, нужные только странице, лежат рядом с ней** (`*-data.ts`, `Effect.fn` с `yield* Db`). Исключение из правила «SQL — в сервисе таблицы»: эти запросы больше никому не нужны.
- **Правила справочника приложение не копирует,** а берёт из `@job-market/geo`.
- **Клиентские компоненты не импортируют корень `@job-market/database`, `@job-market/geo/server`, `src/runtime.ts` и `*-runtime.ts`, а из корня `@job-market/vacancies` берут только типы (`import type`):** иначе драйвер базы попадёт в браузерный бандл. Значения фильтров вакансий — из `@job-market/vacancies/client`.

## Параметры адреса

- **Параметры адреса читай и меняй только через [nuqs](https://nuqs.dev),** а не вручную: без `searchParams['x']`, `URLSearchParams`, `split(',')` и `router.push` со склеенной строкой. Пример — `src/app/vacancies/vacancy-filters-url.ts`. `URLSearchParams`, `useSearchParams`, `await searchParams` и `router.push` с шаблонной строкой роняют `pnpm check` (ast-grep `url-params-via-nuqs`).
- **Парсеры страницы — один объект рядом с ней,** из `nuqs/server`. Сервер читает им адрес через `createLoader`, ссылки собирает `createSerializer`, клиент меняет адрес `useQueryStates` с тем же объектом.
- **Значение из списка — `parseAsStringLiteral(список)`, id — свой `createParser`** с проверкой формата. Мусор из адреса парсер отбрасывает сам, отдельной проверки не пиши.
- **Клиент меняет адрес с `shallow: false`,** иначе серверная страница не пересчитает данные. Сменился фильтр — сбрасывай страницу (`page: null`).

## Интерфейс

Mantine, тема — `src/theme.ts`.

- **Минимально меняй дефолтный вид и поведение компонентов Mantine.** Сначала ищи готовый компонент и его штатные пропсы.
- **Кастомизируй пропсами со значениями-токенами темы** (`gap="md"`, `c="dimmed"`), а не числами и пикселями. Раскладка — `Stack`, `Group`, `SimpleGrid`, `Grid`, `Container`, а не свои обёртки с CSS.
- **Пропсов не хватает** — по порядку: `classNames`/`styles` → CSS Modules с переменными Mantine → `theme.ts`, если правка нужна везде. Инлайн-`style` с захардкоженными значениями — нет.
- **Новые общие токены — в `src/theme.ts`,** а не по месту.

## Инварианты

- **Без `CRON_SECRET` кроны отвечают 401 всем:** пустая переменная не пропускает `Bearer undefined`. Заголовок сравнивается за постоянное время (`timingSafeEqual`).
- **Окно повторов `retryAfterFailure` (≈ 31 мин на 6 доставок) короче часовой аренды `claimDue` в `@job-market/boards`:** удлинишь повторы — одну доску опросят параллельно. Правило — в `packages/boards/AGENTS.md`.
- **Миграции применяет сборка Vercel на проде и на превью** (`buildCommand` в `vercel.json`): упавшая миграция оставляет прод на прошлом деплое.
- **У превью своя ветка базы Neon.** Если в интеграции Neon для Preview выключить «Create database branch for deployment», превью получит адрес прода, и миграции неслитого PR уйдут в прод.
- **`agentRules: false` в `next.config.ts` не убирай:** иначе `next dev`, запущенный агентом, дописывает в этот файл свой английский блок.
- **Без `EVALS_PASSWORD` раздел `/evals` закрыт всем** (`src/proxy.ts`, Basic Auth): кнопка запуска тратит подписку.
- **`LOG_LEVEL` — имя уровня Effect с заглавной буквы** (`Info`, `Debug`): другое значение не даст собрать рантайм.

## Команды

- `pnpm --filter @job-market/web dev` — поднимает базу, применяет миграции и запускает `next dev`. Переменные окружения — `.env.example`.
