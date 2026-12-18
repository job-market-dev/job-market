# Опрос доски

`Scheduler.poll(boardId)` опрашивает одну доску: читает её заново, забирает все открытые вакансии из API Greenhouse или Ashby, сохраняет их в `api_boards.provider_vacancies`, закрывает пропавшие и открывает вернувшиеся, кладёт строки, которые ждут [разбора моделью](vacancy-parsing.md), в очередь и пишет итог в историю `api_boards.board_polls`. Доску в очередь Vercel Queues `poll-board` ставит [крон](board-polling.md), очередь на каждое сообщение вызывает роут `POST /api/queues/poll-board`, а тот — `Scheduler.poll`.

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant Q as Vercel Queues
  participant R as route queues/poll-board
  participant S as Scheduler
  participant B as Boards
  participant F as Fetcher
  participant P as Greenhouse API или Ashby API
  participant RJ as ProviderVacancies
  participant V as Vacancies
  participant PQ as Queue
  participant D as Db
  Q->>R: POST /api/queues/poll-board { boardId }
  R->>+S: Scheduler.poll(boardId)
  S->>+B: load(boardId)
  B->>+D: SELECT boards WHERE id
  D-->>-B: строка или нет
  B-->>-S: Board или нет
  alt доски нет или выключена
    S->>S: skipped, без запроса к провайдеру
  else доска есть
    S->>+F: run(board)
    F->>+P: GET все открытые вакансии доски
    P-->>-F: JSON или ошибка
    alt список прочитан
      Note over F,D: одна транзакция, открывает Fetcher
      F->>+RJ: upsert(board.id, вакансии)
      RJ->>+D: INSERT provider_vacancies ON CONFLICT DO UPDATE, частями по 100
      D-->>-RJ: строки
      RJ-->>-F: новые, изменённые, pending, вернувшиеся
      F->>+RJ: closeMissing(board.id, externalId из ответа)
      RJ->>+D: UPDATE provider_vacancies SET closed_at WHERE нет в ответе
      D-->>-RJ: закрытые строки
      RJ-->>-F: закрытые, их вакансии
      F->>+V: close(вакансии закрытых строк, gone) и reopen(вернувшихся)
      V->>+D: UPDATE vacancies
      D-->>-V: готово
      V-->>-F: готово, COMMIT
      loop каждая строка pending, до 10 одновременно
        F->>+PQ: send(providerVacancyId, contentHash)
        PQ-->>-F: принято очередью
      end
    end
    F-->>-S: числа, BoardFetchError, ошибка базы или ошибка отправки
    alt ошибка отправки в очередь разбора
      S->>S: без recordPoll, poll падает
    else числа, BoardFetchError или ошибка базы
      S->>+B: recordPoll(board, ok или failed)
      B->>+D: INSERT board_polls, UPDATE boards счётчик, next_run_at, last_error
      D-->>-B: записано
      B-->>-S: записано
    end
  end
  S-->>-R: skipped, ok или failed, или ошибка
  alt ошибка poll
    R-->>Q: 500, очередь доставит сообщение снова
  else итог есть
    R-->>Q: 200, сообщение обработано
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`api_boards.boards`](../database.md#api_boardsboards) | читает, пишет | Доска по id; итог опроса в `consecutive_failures`, `last_error`, `last_fetched_at`, `last_success_at` и `next_run_at`. |
| [`api_boards.board_polls`](../database.md#api_boardsboard_polls) | пишет | Строка на каждый опрос с итогом `ok` или `failed`: начало, конец, числа или текст ошибки. |
| [`api_boards.provider_vacancies`](../database.md#api_boardsprovider_vacancies) | пишет | Вакансии доски как есть: поля провайдера, весь ответ в `raw`, `content_hash`; изменённая строка снова `pending`, пропавшая — с `closed_at`. |
| [`vacancies`](../database.md#vacancies) | пишет | `closed_at` и `closed_reason = gone` у вакансии пропавшей строки; у вернувшейся снимаются. |

## Правила

- **В теле сообщения только `{ boardId }`, доску опрос читает заново по id.** Выключенная за это время или удалённая доска — `skipped`: запроса к провайдеру нет, история и доска не меняются. Повторное сообщение для той же доски безопасно: запись вакансий идемпотентна, лишняя строка истории не страшна.
- **Каждый опрос с итогом `ok` или `failed` — строка `board_polls`, и он же ставит доске следующий опрос; `skipped` не пишется.** `started_at` и `finished_at` берутся из `Clock`. Удача: `consecutive_failures = 0`, `last_error = NULL`, `last_fetched_at` и `last_success_at` = сейчас, `next_run_at` = сейчас + `interval_minutes`. Сбой: `consecutive_failures` + 1, `last_error`, `last_fetched_at` = сейчас, `next_run_at` = сейчас + `min(30 мин · 2^(счётчик − 1), 24 ч)` — первый сбой 30 минут, дальше вдвое больше; вакансии доски при сбое не закрываются. История не чистится.
- **В `failed` идут `BoardFetchError` и ошибка базы при записи вакансий; остальные ошибки валят `poll`.** Ошибка чтения доски, ошибка отправки строки в очередь разбора и ошибка записи самой истории — строки истории нет, роут бросает исключение в `handleCallback` (ответ 500), и очередь доставит сообщение снова через 1, 2, 4, 8 и 16 минут; после шестой доставки сообщение снимается (`retry` роута, как у `parse-provider-vacancy`). Это примерно 31 минута — меньше часа, на который `claimDue` сдвинул `next_run_at`, поэтому одна доска не опрашивается параллельно; если и повторы не помогли, через час доску снова возьмёт крон. Строки, которые не ушли в разбор, остаются `pending` и уйдут при следующем опросе.
- **Список вакансий доски либо полный, либо ошибка.** Таймаут 30 с на запрос вместе с телом, статус не 2xx, редирект (он не следуется), ответ не по схеме, адрес доски не на известном хосте или не из одной части пути — `BoardFetchError`, а не пустой список. Провайдера выбирает реестр `PROVIDERS` в `fetcher/`. Скрытые вакансии Ashby (`isListed: false`) не сохраняются, а сохранённая раньше закрывается как пропавшая; зарплата Ashby берётся, только если доска её показывает, компонент `Salary` ровно один и его интервал — час, день, неделя, месяц или год; у Greenhouse `workplace` и зарплата всегда `null`.
- **Изменённая на доске вакансия разбирается заново.** Другой `content_hash` у известной строки — строка `pending`, `last_error` очищается, `vacancy_id` сохраняется, и разбор обновит ту же вакансию; тот же хеш — статус и поля разбора прежние. Изменённые и вернувшиеся строки `upsert` находит по прежней строке, которую подзапрос в `RETURNING` читает из снимка до записи.
- **Вакансии доски пишутся частями по 100 строк (`ROWS_PER_INSERT`), по очереди, в транзакции опроса.** Весь `INSERT` с параметрами Postgres держит в оперативной памяти, и большая доска одним запросом роняла базу по памяти. Подзапрос в `RETURNING` каждой части видит снимок до записи своей части; строки разных частей не пересекаются по `(board_id, external_id)`, поэтому итог тот же, что у одного запроса.
- **Пропавшая с доски вакансия закрывается, вернувшаяся — открывается, одной транзакцией.** Открытая строка доски, которой нет в полном ответе, получает `closed_at`, а её вакансия — `closed_at` и `closed_reason = gone`; пустой список закрывает все открытые строки доски. Закрытая строка снова в ответе — `closed_at` снимается у строки, а у вакансии — только при `closed_reason = gone`. Запись строк, закрытие и открытие — одна `Db.transaction` в `Fetcher.run`: ошибка записи не закрывает ничего.
- **В очередь разбора идут все строки из ответа доски, которые после записи ещё `pending`, а не только новые и изменённые, — после `COMMIT`.** Закрытая строка в очередь не идёт. Ключ идемпотентности сообщения — `деплой:id:content_hash` (`VERCEL_DEPLOYMENT_ID`): очередь не дублирует сообщение одной версии строки, отправленное этим деплоем за последние 24 часа, но новую версию и отправку из нового деплоя пропускает; деплой в ключе нужен, потому что очередь доставляет сообщение только в отправивший его деплой. В теле сообщения только `{ providerVacancyId }`, повтор разбора безопасен.

## Код

- `apps/web/src/app/api/queues/poll-board/route.ts` — точка входа: `handleCallback` из `@vercel/queue`, `Scheduler.poll`.
- `apps/web/vercel.json` — подписка роута на топик `poll-board` (`experimentalTriggers`), задержку повторов задаёт `retry` роута.
