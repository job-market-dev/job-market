# Постановка досок в очередь

Vercel Cron каждые 15 минут вызывает роут `GET /api/cron/api-boards`, а тот — только `Scheduler.run`: планировщик берёт доски компаний, которым пора, и отправляет id каждой в очередь Vercel Queues `poll-board`. Саму доску опрашивает [опрос доски](board-fetch.md) — отдельный вызов на каждое сообщение.

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant C as Vercel Cron
  participant R as route cron/api-boards
  participant S as Scheduler
  participant B as Boards
  participant BQ as BoardQueue
  participant D as Db
  C->>R: GET /api/cron/api-boards
  alt нет Bearer CRON_SECRET
    R-->>C: 401
  else секрет верный
    R->>+S: Scheduler.run()
    S->>+B: claimDue(50)
    B->>+D: UPDATE boards SET next_run_at = now + 1 ч WHERE пора, LIMIT 50, SKIP LOCKED
    D-->>-B: строки досок
    B-->>-S: Board[], до 50
    loop каждая доска, до 10 одновременно
      S->>+BQ: send(boardId, dueAt)
      BQ-->>-S: принято очередью
    end
    S-->>-R: queued
    alt ошибка claimDue или отправки
      R-->>C: 500
    else всё прошло
      R-->>C: 200 JSON queued
    end
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.boards`](../database.md#api_boardsboards) | читает, пишет | Какие доски пора опросить; сдвиг `next_run_at` на час, пока доска ждёт опроса. Доски и их компании в `companies` заводят миграции данных в `packages/database/migrations`: Airbnb и Ramp с интервалом сутки, доски из списков hypercareercompanies и hellonewjob — 6 часов, у каждой своя компания. |

## Правила

- **Крон только ставит доски в очередь, до 50 за запуск.** Запросов к провайдерам и разбора в кроне нет: каждую доску опрашивает отдельный вызов потребителя очереди, поэтому сотня досок не упирается в `maxDuration` крона.
- **`Boards.claimDue(50)` сдвигает `next_run_at` на 1 час вперёд — это срок, за который опрос должен прийти.** Одним `UPDATE` с `FOR UPDATE SKIP LOCKED` он берёт включённые доски с `next_run_at <= now`, давно ждущие первыми, и возвращает строки целиком, поэтому параллельный запуск эти доски не возьмёт. Окончательный `next_run_at` ставит сам опрос доски.
- **Потерянное сообщение не теряет доску.** Если сообщение не ушло или опрос упал без записи, через час `claimDue` возьмёт доску снова. Ошибка `claimDue` или отправки валит запуск с ответом 500; уже отправленные сообщения остаются в очереди.
- **Ключ идемпотентности сообщения — `деплой:boardId:dueAt`** (`VERCEL_DEPLOYMENT_ID`, `dueAt` — `next_run_at`, который поставил `claimDue`). Деплой в ключе нужен, потому что очередь доставляет сообщение только в отправивший его деплой; `dueAt` — чтобы следующий опрос той же доски не отбросился как повтор. В теле сообщения только `{ boardId }`.

## Код

- `apps/web/src/app/api/cron/api-boards/route.ts` — точка входа: проверка `CRON_SECRET`, `Scheduler.run`.
- `apps/web/vercel.json` — расписание крона.
