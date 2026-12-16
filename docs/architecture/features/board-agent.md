# Запуск агента доски

Каждые 15 минут Vercel Cron будит в GitHub workflow «Claude agent», а тот берёт задачи из колонки Ready доски и открывает по ним pull request.

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant C as Vercel Cron
  participant R as route cron/claude-agent
  participant GH as GitHub API
  participant A as GitHub Actions
  C->>+R: GET с Bearer CRON_SECRET, каждые 15 минут
  alt нет или неверный секрет
    R-->>C: 401
  else секрет верный
    R->>+GH: POST actions/workflows/claude-agent.yml/dispatches, ref main
    alt нет токена, сбой сети или ответ не 2xx
      GH-->>R: ошибка
      R-->>C: 500
    else принято
      GH-->>-R: 204
      R-->>-C: 200 и dispatched true
      GH-)A: запуск workflow Claude agent
      A->>+GH: pick, перенести issue из Ready без блокеров и метки blocked в In progress
      GH-->>-A: взятые issue
      loop каждая взятая issue, параллельно
        A->>+GH: implement, агент пушит ветку и открывает PR
        GH-->>-A: номер PR или причина отказа
        A->>+GH: issue в Review или с причиной в Backlog
        GH-->>-A: колонка доски обновлена
      end
    end
  end
```

## Данные

Таблиц не трогает.

## Правила

- **Своего расписания у workflow нет.** Расписание GitHub Actions срабатывает редко и непредсказуемо, поэтому workflow будит крон Vercel в 7, 22, 37 и 52 минуты каждого часа круглосуточно.
- **Ответ 200 значит только, что GitHub принял `workflow_dispatch`.** Взяты ли задачи и чем кончился запуск, роут не знает и не ждёт.
- **Токен `GITHUB_DISPATCH_TOKEN` читается при каждом запуске.** Без него рантайм собирается, а запуск падает и роут отвечает 500.
- **Workflow всегда идёт с `main`** репозитория `job-market-dev/job-market`, адрес задан в роуте, а не берётся из деплоя.
- **Issue с меткой `blocked`, с открытым блокером и эпики не берутся:** остаются в Ready. Метку `blocked` на issue ставит проверка задачи-фичи (`issue-check.yml`), пока в тексте есть противоречия.
- **Задачу не возьмут дважды.** Запуски `pick` идут по очереди (`concurrency` `claude-agent-pick`), а взятая issue сразу уходит из Ready в In progress.
- **Нет колонки на доске — карточка не переносится, запуск не падает.** Без колонок Ready и In progress `pick` ничего не берёт; без нужной колонки или без карточки issue на доске `move` её не переносит. В обоих случаях — только предупреждение в логе запуска.
- **Упавшую проверку на PR агента чинит задача `fix` того же workflow.** Её будит `workflow_run`, когда «Claude review», «CI» или «Docs review» упали на PR из ветки `claude/`. Черновики, закрытые PR и устаревшие коммиты она пропускает, раундов — не больше 5, дальше метка `blocked` и комментарий «Нужно решение человека». Ревью, где все блокирующие замечания ждут человека, тоже пропускает.
- **Без `CRON_SECRET` роут отвечает 401 всем.** Пустая переменная не пропускает `Bearer undefined`, заголовок сравнивается за постоянное время.

## Код

- `apps/web/src/app/api/cron/claude-agent/route.ts` — точка входа: проверка секрета и `workflow_dispatch`.
- `apps/web/vercel.json` — расписание крона, `7,22,37,52 * * * *`.
- `.github/workflows/claude-agent.yml` — workflow «Claude agent»: задачи `pick`, `implement` и `fix`.
- `.github/scripts/board.sh` — чтение доски и перенос карточек.
