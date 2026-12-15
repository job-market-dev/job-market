# Опрос досок вакансий

Vercel Cron каждые 15 минут вызывает роут `GET /api/cron/api-boards`: он берёт доски компаний, которым пора, забирает все их открытые вакансии из API Greenhouse и Ashby и сохраняет их в `api_boards.raw_jobs`. После опроса тот же запуск [разбирает вакансии моделью](vacancy-parsing.md).

## Сценарий

```mermaid
sequenceDiagram
  participant C as Vercel Cron
  participant R as route cron/api-boards
  participant P as runBoardPipeline
  participant F as BoardFetcher
  participant G as Greenhouse API
  participant A as Ashby API
  participant D as Db
  C->>R: GET /api/cron/api-boards
  opt нет Bearer CRON_SECRET
    R-->>C: 401
  end
  R->>P: runBoardPipeline()
  P->>D: claimDueBoards, до 5 досок, сдвиг next_run_at
  D-->>P: доски
  loop каждая доска, до 5 одновременно
    P->>F: fetchJobs(board)
    alt provider greenhouse
      F->>G: GET v1/boards/token/jobs
      G-->>F: вакансии
    else provider ashby
      F->>A: GET posting-api/job-board/slug
      A-->>F: вакансии
    end
    alt доска прочитана
      F-->>P: строки BoardRawJob
      P->>D: upsert raw_jobs по board_id и external_id
      P->>P: лог API board polled
    else BoardFetchError или ошибка записи
      P->>P: лог API board poll failed
    end
  end
  P-->>R: boards, failedBoards, fetched, inserted
  R->>R: runRawJobParsing, разбор вакансий моделью
  alt ошибка базы, разбора или сборки рантайма
    R-->>C: 500
  else
    R-->>C: 200 JSON с итогами
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.boards`](../database.md#api_boardsboards) | читает, пишет | Какие доски пора опросить; сдвиг `next_run_at` на `interval_minutes`. |
| [`api_boards.raw_jobs`](../database.md#api_boardsraw_jobs) | пишет | Вакансии доски как есть: поля провайдера, весь ответ в `raw`, `content_hash`. |

## Правила

- **За запуск — не больше 5 досок, все одной волной.** `claimDueBoards` одним `UPDATE` с `FOR UPDATE SKIP LOCKED` берёт включённые доски с `next_run_at <= now`, давно ждущие первыми, и сразу сдвигает им `next_run_at`: параллельный запуск эти доски не возьмёт.
- **Сбой одной доски не прерывает опрос.** Ошибка чтения или записи доски попадает в лог и в `failedBoards`, остальные доски опрашиваются; повтора нет — `next_run_at` уже сдвинут, доска ждёт полный интервал. Ошибка самого `claimDueBoards` валит запуск с ответом 500, и разбор тогда не идёт.
- **Список вакансий доски либо полный, либо ошибка.** Таймаут 30 с на запрос вместе с телом, статус не 2xx, редирект (он не следуется), ответ не по схеме, адрес доски не на известном хосте или не из одной части пути — `BoardFetchError`, а не пустой список.
- **Upsert обновляет только поля провайдера, `raw` и `content_hash`.** `status`, `vacancy_id` и прочие поля разбора не трогает, поэтому изменённая на доске вакансия заново не разбирается; `inserted` считает только новые строки (`xmax = 0`). Пропавшие с доски вакансии не закрываются.
- **Скрытые вакансии Ashby (`isListed: false`) не сохраняются.** Зарплата Ashby берётся, только если доска её показывает, компонент `Salary` ровно один и его интервал — час, день, неделя, месяц или год; у Greenhouse `workplace` и зарплата всегда `null`.
- **Рантайм крона собирает и слой модели разбора.** Без `AI_GATEWAY_API_KEY` роут отвечает 500 ещё до опроса досок.

## Код

- `apps/web/src/app/api/cron/api-boards/route.ts` — точка входа: проверка `CRON_SECRET`, опрос, затем разбор.
- `apps/web/src/app/api/cron/cron-secret.ts` — проверка заголовка `Authorization`.
- `apps/web/vercel.json` — расписание крона.
- `packages/api-boards/src/board-pipeline.ts` — выбор досок, опрос, upsert в `raw_jobs`, итоги.
- `packages/api-boards/src/board-fetcher.ts` — сервис `BoardFetcher`: выбор провайдера.
- `packages/api-boards/src/greenhouse.ts` — доска Greenhouse.
- `packages/api-boards/src/ashby.ts` — доска Ashby.
- `packages/api-boards/src/provider-request.ts` — общий запрос к провайдеру: хост и слаг, таймаут, схема ответа.
- `packages/api-boards/src/board-job.ts` — `BoardRawJob`, `contentHashOf`, `BoardFetchError`.
- `packages/api-boards/src/html-to-markdown.ts` — описание вакансии из HTML в Markdown.
