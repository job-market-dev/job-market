# Опрашивать доски по расписанию next_run_at

### Задача

Сейчас крон (`apps/web/vercel.json`, раз в 15 мин) опрашивает все включённые доски подряд: Airbnb опрашивается каждые 15 мин вместо `interval_minutes`, а с десятками досок запуск не уложится в `maxDuration`. Нужно брать только доски, которые пора опросить: `claimDueBoards` одним `UPDATE … FOR UPDATE SKIP LOCKED` берёт до заданного лимита включённых досок с `next_run_at <= now`, старейшие первыми, и ставит им `next_run_at = now + interval_minutes`. `now` берётся из `Clock` и передаётся в запрос параметром, а не `now()` Postgres. Взятые доски опрашиваются с явным `concurrency`. Сбой одной доски (`BoardFetchError` или ошибка записи) пишется в лог с `Cause` и `boardId` и не роняет остальные; такая доска ждёт следующего `next_run_at`. После мержа Airbnb опрашивается раз в сутки.

### Источник

- `BoardScheduler`, запрос `claimDueBoards`: [api-boards-services/README.md](docs/architecture/api-boards-services/README.md).
- Столбцы `boards.next_run_at`, `interval_minutes`: [ingestion-schema/README.md](docs/architecture/ingestion-schema/README.md).

### Критерии готовности

- [ ] Опрашиваются только включённые доски с `next_run_at <= now`, по возрастанию `next_run_at`, не больше лимита за запуск; их `next_run_at` сдвигается на `interval_minutes` от `now`.
- [ ] Лимит и `concurrency` — именованные значения; почему запуск с ними укладывается в `maxDuration` роута, записано в `AGENTS.md` пакета.
- [ ] Два одновременных `claimDueBoards` возвращают непересекающиеся наборы досок.
- [ ] Сбой одной доски — `Effect.logError` с `Cause`, остальные опрашиваются; итог запуска считает упавшие доски. Ошибка `claimDueBoards` — ошибка функции.
- [ ] Тесты на тестовой базе: выбор, порядок и сдвиг досок, лимит, выключенная доска не берётся, сбой одной доски; время — `TestClock`.
- [ ] `AGENTS.md` `packages/api-boards` (правила, «Ограничения») и `apps/web` (контракт крон-роута) обновлены; `pnpm check` зелёный.

### Вне задачи

- Очередь опросов (`BoardScheduler.tick`, `BoardFetchQueue`), `fetch_runs`, `consecutive_failures` и пауза после сбоев.

### Интерфейс

- Запуск опроса — уже существующая `runBoardPipeline()` из `@job-market/api-boards`; доску читает сервис `BoardFetcher`, его сбой — `BoardFetchError`.
- Проверка заводит доски в таблицах `boards` и `companies` через сервис `Db` из `@job-market/database`.
