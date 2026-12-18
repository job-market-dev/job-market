# Опрос досок вакансий

Vercel Cron каждые 15 минут вызывает роут `GET /api/cron/api-boards`, а тот — только `Scheduler.run`: планировщик берёт доски компаний, которым пора, и отдаёт каждую `Fetcher`. Фетчер забирает все открытые вакансии доски из API Greenhouse или Ashby, сохраняет их в `api_boards.provider_vacancies`, закрывает пропавшие с доски вакансии и открывает вернувшиеся, а id строк доски, которые ещё ждут [разбора моделью](vacancy-parsing.md), кладёт в очередь.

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
  participant F as Fetcher
  participant P as Greenhouse API или Ashby API
  participant RJ as ProviderVacancies
  participant V as Vacancies
  participant Q as Queue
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
      S->>F: run(board)
      F->>F: PROVIDERS[board.provider]
      F->>P: GET все открытые вакансии доски
      alt список прочитан и разобран
        P-->>F: JSON со всеми открытыми вакансиями
        Note over F,D: одна транзакция, открывает Fetcher
        F->>+RJ: upsert(board.id, вакансии)
        RJ->>+D: INSERT provider_vacancies ON CONFLICT (board_id, external_id) DO UPDATE, другой хеш — pending, closed_at NULL
        D-->>-RJ: строки: новая, изменённая, вернувшаяся, прежняя
        RJ-->>-F: число новых и изменённых, id и хеш строк pending, вакансии вернувшихся
        F->>+RJ: closeMissing(board.id, externalId из ответа)
        RJ->>+D: UPDATE provider_vacancies SET closed_at WHERE нет в ответе и открыта
        D-->>-RJ: закрытые строки
        RJ-->>-F: число закрытых строк, их вакансии
        F->>+V: close(вакансии закрытых строк, gone)
        V->>+D: UPDATE vacancies SET closed_at, closed_reason WHERE открыта
        D-->>-V: закрыто
        V-->>-F: закрыто
        F->>+V: reopen(вакансии вернувшихся строк)
        V->>+D: UPDATE vacancies SET closed_at NULL WHERE closed_reason gone
        D-->>-V: открыто
        V-->>-F: открыто, COMMIT
        loop каждая строка pending, до 10 одновременно
          F->>Q: send(providerVacancyId, contentHash)
          Q-->>F: принято очередью
        end
        F-->>S: fetched, inserted, changed, closed, queued
        S->>S: лог API board polled
      else не 2xx, таймаут 30 с или JSON не по схеме
        P-->>F: ошибка или ответ не по схеме
        F-->>S: BoardFetchError
        S->>S: лог API board poll failed, доска в failedBoards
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
| [`api_boards.boards`](../database.md#api_boardsboards) | читает, пишет | Какие доски пора опросить; сдвиг `next_run_at` на `interval_minutes`. Доски и их компании в `companies` заводят миграции данных в `packages/database/migrations`: Airbnb и Ramp с интервалом сутки, доски из списков hypercareercompanies и hellonewjob — 6 часов, у каждой своя компания. |
| [`api_boards.provider_vacancies`](../database.md#api_boardsprovider_vacancies) | пишет | Вакансии доски как есть: поля провайдера, весь ответ в `raw`, `content_hash`; изменённая строка снова `pending`, пропавшая — с `closed_at`. |
| [`vacancies`](../database.md#vacancies) | пишет | `closed_at` и `closed_reason = gone` у вакансии пропавшей строки; у вернувшейся снимаются. |

## Правила

- **Роут крона зовёт только `Scheduler.run`.** Разбор в кроне не идёт: каждую новую строку разбирает отдельный вызов потребителя очереди, поэтому долгий разбор не съедает `maxDuration` крона.
- **За запуск — не больше 5 досок, все одной волной.** `Boards.claimDue(5)` одним `UPDATE` с `FOR UPDATE SKIP LOCKED` берёт включённые доски с `next_run_at <= now`, давно ждущие первыми, сразу сдвигает им `next_run_at` и возвращает строки целиком: фетчер получает `Board` и доску заново не читает, а параллельный запуск эти доски не возьмёт.
- **Сбой одной доски не прерывает опрос.** `BoardFetchError`, ошибка записи или отправки в очередь — запись в лог и `failedBoards`, остальные доски опрашиваются; повтора нет: `next_run_at` уже сдвинут. Ошибка самого `Boards.claimDue` валит запуск с ответом 500.
- **Список вакансий доски либо полный, либо ошибка.** Таймаут 30 с на запрос вместе с телом, статус не 2xx, редирект (он не следуется), ответ не по схеме, адрес доски не на известном хосте или не из одной части пути — `BoardFetchError`, а не пустой список: при `BoardFetchError` ничего не закрывается. Провайдера выбирает реестр `PROVIDERS` в `fetcher/`: у каждого значения `boards.provider` есть запись, это проверяет компилятор.
- **Изменённая на доске вакансия разбирается заново.** Другой `content_hash` у известной строки — строка `pending`, `last_error` очищается, `vacancy_id` сохраняется, и разбор обновит ту же вакансию; тот же хеш — статус и поля разбора прежние. Изменённые и вернувшиеся строки `upsert` находит по прежней строке, которую подзапрос в `RETURNING` читает из снимка до записи.
- **Пропавшая с доски вакансия закрывается, вернувшаяся — открывается, одной транзакцией.** Открытая строка доски, которой нет в полном ответе, получает `closed_at`, а её вакансия — `closed_at` и `closed_reason = gone`; пустой список закрывает все открытые строки доски. Закрытая строка снова в ответе — `closed_at` снимается у строки, а у вакансии — только при `closed_reason = gone`: закрытую по другой причине опрос не открывает. Запись строк, закрытие и открытие — одна `Db.transaction` в `Fetcher.run`: ошибка записи не закрывает ничего.
- **В очередь идут все строки из ответа доски, которые после записи ещё `pending`, а не только новые и изменённые, — после `COMMIT`.** Так строка, которая записалась, но не ушла в очередь, уходит в разбор при следующем опросе своей доски; закрытая строка в очередь не идёт, а пришедшее раньше сообщение разбор пропустит. Ключ идемпотентности сообщения — `деплой:id:content_hash` (`VERCEL_DEPLOYMENT_ID`): очередь не дублирует сообщение одной версии строки, отправленное этим деплоем за последние 24 часа, но новую версию и отправку из нового деплоя пропускает. Деплой в ключе нужен, потому что очередь доставляет сообщение только в отправивший его деплой. В теле сообщения только `{ providerVacancyId }`, повтор разбора безопасен ([разбор](vacancy-parsing.md)).
- **Скрытые вакансии Ashby (`isListed: false`) не сохраняются, а сохранённая раньше закрывается как пропавшая.** Зарплата Ashby берётся, только если доска её показывает, компонент `Salary` ровно один и его интервал — час, день, неделя, месяц или год; у Greenhouse `workplace` и зарплата всегда `null`.

## Код

- `apps/web/src/app/api/cron/api-boards/route.ts` — точка входа: проверка `CRON_SECRET`, `Scheduler.run`.
- `apps/web/vercel.json` — расписание крона.
