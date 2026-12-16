# Опрос досок вакансий

Vercel Cron каждые 15 минут вызывает роут `GET /api/cron/api-boards`, а тот — только `BoardScheduler.run`: планировщик берёт доски компаний, которым пора, и отдаёт каждую `BoardFetcher`. Фетчер забирает все открытые вакансии доски из API Greenhouse или Ashby, сохраняет их в `api_boards.provider_vacancies` и кладёт id новых строк в очередь [разбора моделью](vacancy-parsing.md).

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
  participant S as BoardScheduler
  participant B as Boards
  participant F as BoardFetcher
  participant P as Greenhouse или Ashby API
  participant RJ as ProviderVacancies
  participant Q as ProviderVacancyQueue
  participant D as Db
  C->>R: GET /api/cron/api-boards
  alt нет Bearer CRON_SECRET
    R-->>C: 401
  else секрет верный
    R->>+S: BoardScheduler.run()
    S->>+B: claimDue(5)
    B->>+D: UPDATE boards SET next_run_at += интервал WHERE пора, LIMIT 5, SKIP LOCKED RETURNING *
    D-->>-B: строки досок
    B-->>-S: Board[], до 5
    loop каждая доска, до 5 одновременно
      S->>F: run(board)
      F->>F: PROVIDERS[board.provider]
      F->>P: GET все открытые вакансии доски
      alt список прочитан и разобран
        P-->>F: JSON со всеми открытыми вакансиями
        F->>+RJ: upsert(board.id, вакансии)
        RJ->>+D: INSERT provider_vacancies ON CONFLICT (board_id, external_id) DO UPDATE
        D-->>-RJ: id и признак новой строки
        RJ-->>-F: id новых строк
        loop каждая новая строка
          F->>Q: send(providerVacancyId)
          Q-->>F: принято очередью
        end
        F-->>S: fetched, inserted
        S->>S: лог API board polled
      else не 2xx, таймаут 30 с или JSON не по схеме
        P-->>F: ошибка или ответ не по схеме
        F-->>S: BoardFetchError
        S->>S: лог API board poll failed, доска в failedBoards
      end
    end
    S-->>-R: boards, failedBoards, fetched, inserted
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
| [`api_boards.boards`](../database.md#api_boardsboards) | читает, пишет | Какие доски пора опросить; сдвиг `next_run_at` на `interval_minutes`. |
| [`api_boards.provider_vacancies`](../database.md#api_boardsprovider_vacancies) | пишет | Вакансии доски как есть: поля провайдера, весь ответ в `raw`, `content_hash`. |

## Правила

- **Роут крона зовёт только `BoardScheduler.run`.** Разбор в кроне не идёт: каждую новую строку разбирает отдельный вызов потребителя очереди, поэтому долгий разбор не съедает `maxDuration` крона.
- **За запуск — не больше 5 досок, все одной волной.** `Boards.claimDue(5)` одним `UPDATE` с `FOR UPDATE SKIP LOCKED` берёт включённые доски с `next_run_at <= now`, давно ждущие первыми, сразу сдвигает им `next_run_at` и возвращает строки целиком: фетчер получает `Board` и доску заново не читает, а параллельный запуск эти доски не возьмёт.
- **Сбой одной доски не прерывает опрос.** `BoardFetchError`, ошибка записи или отправки в очередь — запись в лог и `failedBoards`, остальные доски опрашиваются; повтора нет: `next_run_at` уже сдвинут. Ошибка самого `Boards.claimDue` валит запуск с ответом 500.
- **Список вакансий доски либо полный, либо ошибка.** Таймаут 30 с на запрос вместе с телом, статус не 2xx, редирект (он не следуется), ответ не по схеме, адрес доски не на известном хосте или не из одной части пути — `BoardFetchError`, а не пустой список. Провайдера выбирает реестр `PROVIDERS` в `fetcher/`: у каждого значения `boards.provider` есть запись, это проверяет компилятор.
- **В очередь идут только новые строки.** `ProviderVacancies.upsert` обновляет у известной строки только поля провайдера, `raw` и `content_hash` и возвращает id вставленных (`xmax = 0`); изменённая на доске вакансия заново не разбирается, пропавшие с доски не закрываются.
- **Скрытые вакансии Ashby (`isListed: false`) не сохраняются.** Зарплата Ashby берётся, только если доска её показывает, компонент `Salary` ровно один и его интервал — час, день, неделя, месяц или год; у Greenhouse `workplace` и зарплата всегда `null`.

## Код

- `apps/web/src/app/api/cron/api-boards/route.ts` — точка входа: проверка `CRON_SECRET`, `BoardScheduler.run`.
- `apps/web/src/app/api/cron/cron-secret.ts` — проверка заголовка `Authorization`.
- `apps/web/src/provider-vacancy-queue.ts` — `ProviderVacancyQueue.layer`: `send` в Vercel Queues.
- `apps/web/vercel.json` — расписание крона.
- `packages/boards/src/scheduler/` — сервис `BoardScheduler`: выбор досок, опрос волной, итоги и логи.
- `packages/boards/src/board/` — сервис `Boards` (`claimDue`) и тип `Board`.
- `packages/boards/src/fetcher/` — сервис `BoardFetcher`, реестр `PROVIDERS`, Greenhouse, Ashby, общий запрос к провайдеру, HTML в Markdown, `BoardFetchError`.
- `packages/boards/src/provider-vacancy/` — сервис `ProviderVacancies` (`upsert`), `BoardProviderVacancy`, `contentHashOf`.
- `packages/boards/src/parser/provider-vacancy-queue.ts` — тег `ProviderVacancyQueue`.
