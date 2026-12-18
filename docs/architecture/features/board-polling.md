# Опрос досок вакансий

Vercel Cron каждые 15 минут вызывает роут `GET /api/cron/api-boards`, а тот — только `Scheduler.run`: планировщик берёт доски компаний, которым пора, и каждую отдаёт [опросу доски](board-fetch.md) `Scheduler.poll`, который забирает её вакансии, кладёт новые и изменённые в очередь разбора и пишет итог в историю.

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
  participant D as Db
  C->>R: GET /api/cron/api-boards
  alt нет Bearer CRON_SECRET
    R-->>C: 401
  else секрет верный
    R->>+S: Scheduler.run()
    S->>+B: claimDue(5)
    B->>+D: UPDATE boards SET next_run_at = now + интервал WHERE пора, LIMIT 5, SKIP LOCKED RETURNING *
    D-->>-B: строки досок
    B-->>-S: Board[], до 5
    loop каждая доска, до 5 одновременно
      S->>S: poll(board.id), см. «Опрос доски»
      alt ошибка poll
        S->>S: лог API board poll failed, доска в failedBoards
      else итог failed
        S->>S: доска в failedBoards
      else итог ok
        S->>S: числа в итог запуска
      end
    end
    S-->>-R: boards, failedBoards, fetched, inserted, changed, closed, queued
    alt ошибка claimDue или сборки рантайма
      R-->>C: 500
    else всё прошло
      R-->>C: 200 JSON с итогами опроса
    end
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.boards`](../database.md#api_boardsboards) | читает, пишет | Какие доски пора опросить; сдвиг `next_run_at` на `interval_minutes`, пока доску опрашивают. Доски и их компании в `companies` заводят миграции данных в `packages/database/migrations`: Airbnb и Ramp с интервалом сутки, доски из списков hypercareercompanies и hellonewjob — 6 часов, у каждой своя компания. |

## Правила

- **Роут крона зовёт только `Scheduler.run`.** Разбор в кроне не идёт: каждую новую строку разбирает отдельный вызов потребителя очереди, поэтому долгий разбор не съедает `maxDuration` крона.
- **За запуск — не больше 5 досок, все одной волной.** `Boards.claimDue(5)` одним `UPDATE` с `FOR UPDATE SKIP LOCKED` берёт включённые доски с `next_run_at <= now`, давно ждущие первыми, сразу сдвигает им `next_run_at` на `interval_minutes` и возвращает строки целиком, поэтому параллельный запуск эти доски не возьмёт. Окончательный `next_run_at` ставит сам опрос доски.
- **Сбой одной доски не прерывает запуск.** Итог `failed` и ошибка `poll` — доска в `failedBoards`, ошибка `poll` ещё и в лог; остальные доски опрашиваются. После ошибки `poll` повтора нет: `next_run_at` остаётся сдвинутым `claimDue`. Ошибка самого `Boards.claimDue` валит запуск с ответом 500.

## Код

- `apps/web/src/app/api/cron/api-boards/route.ts` — точка входа: проверка `CRON_SECRET`, `Scheduler.run`.
- `apps/web/vercel.json` — расписание крона.
