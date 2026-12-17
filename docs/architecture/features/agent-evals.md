# Эвалы агента

Разработчик на страницах `/evals` настраивает конфиги агента, запускает прогон «задачи × конфиги × повторы» и смотрит итоги: долю зачтённых попыток по конфигам и дифф каждой попытки с эталонным решением. Попытки выполняет workflow `evals.yml` в GitHub Actions.

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant U as Разработчик
  participant P as page /evals
  participant C as EvalConfigs
  participant R as EvalRuns
  participant T as EvalTrials
  participant G as EvalGitHub
  participant DB as Db
  participant A as GitHub Actions
  U->>+P: открыть /evals
  P->>+R: list()
  R->>+DB: SELECT evals.runs ORDER BY id DESC LIMIT 100
  DB-->>-R: прогоны
  R-->>-P: последние прогоны
  P->>+T: countsByRun(id прогонов)
  T->>+DB: SELECT evals.trials GROUP BY run_id, config, status, verdict
  DB-->>-T: счётчики
  T-->>-P: попытки по конфигам
  P-->>-U: список прогонов
  U->>+P: открыть редактор /evals/configs/имя или /evals/configs/new
  P->>+C: list(), get(имя), если конфига нет в списке (архивный)
  C->>+DB: SELECT evals.configs
  DB-->>-C: конфиги
  C-->>-P: конфиг для редактора и список «сравнить с» или 404
  P->>+G: layerFiles()
  G-->>-P: AGENTS.md и skills в main или ошибка: тогда только свои файлы конфига и предупреждение
  opt показать файл из main
    P->>+G: fileText(путь), путь проверен filePathProblem
    G-->>-P: текст файла или ошибка
  end
  P-->>-U: редактор
  U->>+P: сохранить конфиг на /evals/configs
  P->>+C: create или update(конфиг)
  C->>+DB: INSERT или UPDATE evals.configs
  DB-->>-C: имя конфига или ни одной строки
  C-->>-P: готово, ConfigNameTaken (create) или false (update: конфига нет)
  P-->>-U: страница конфига или ошибка у формы
  opt убрать конфиг
    U->>+P: Убрать на странице конфига
    P->>+C: archive(имя)
    C->>+DB: UPDATE evals.configs SET archived_at
    DB-->>-C: готово
    C-->>-P: готово, list больше не показывает конфиг, update снимает архив
    P-->>-U: список конфигов
  end
  U->>+P: открыть /evals/new
  P->>+G: tasks()
  G-->>-P: задачи из evals/tasks в main
  P->>+C: list()
  C->>+DB: SELECT evals.configs WHERE archived_at IS NULL
  DB-->>-C: конфиги
  C-->>-P: конфиги
  P-->>-U: форма запуска
  U->>+P: Запустить на /evals/new
  P->>+C: get(имя) для каждого конфига
  C->>+DB: SELECT evals.configs WHERE name
  DB-->>-C: настройки
  C-->>-P: копии конфигов
  P->>+R: create(задачи, копии, повторы)
  R->>+DB: транзакция под pg_advisory_xact_lock: SELECT идущие прогоны (queued/running за 12 часов), INSERT evals.runs
  DB-->>-R: id прогона
  R-->>-P: id или RunNotAllowed
  P->>+G: dispatch(id)
  G-->>-P: принято или ошибка, прогон закрыт с ошибкой
  P-->>-U: страница прогона
  G-)A: workflow_dispatch evals.yml, run = id
  A->>+R: start(id), addTasks(задачи с файлами эталона)
  R->>+DB: UPDATE evals.runs SET running, INSERT evals.run_tasks
  DB-->>-R: план прогона
  R-->>-A: задачи, копии конфигов, повторы или null, если прогона нет
  A->>+T: queue(id, задача × конфиг × повтор)
  T->>+DB: INSERT ON CONFLICT DO NOTHING evals.trials
  DB-->>-T: попытки в очереди
  T-->>-A: готово
  loop каждая попытка, до 10 сразу
    A->>+T: start, затем record(итог, файлы, лог)
    T->>+DB: INSERT ON CONFLICT evals.trials
    DB-->>-T: строка попытки
    T-->>-A: записано
  end
  A->>+T: closeUnfinished(id)
  T->>+DB: UPDATE evals.trials SET done, error WHERE не done
  DB-->>-T: закрытые попытки
  T-->>-A: закрыто N
  A->>+R: finish(id, ошибка или null)
  R->>+DB: UPDATE evals.runs SET finished или failed
  DB-->>-R: готово
  R-->>-A: готово
  U->>+P: страница прогона или попытки
  opt страница попытки
    P->>+T: get(id попытки)
    T->>+DB: SELECT evals.trials WHERE id
    DB-->>-T: попытка
    T-->>-P: итог, файлы до и после, id прогона и задача
  end
  P->>+R: get(id прогона), на странице попытки ещё task(id прогона, задача)
  R->>+DB: SELECT evals.runs WHERE id, SELECT evals.run_tasks WHERE run_id, task
  DB-->>-R: прогон, задача с файлами эталона
  R-->>-P: копии конфигов, файлы эталона
  P->>+T: listByRun(id прогона)
  T->>+DB: SELECT evals.trials WHERE run_id
  DB-->>-T: попытки прогона
  T-->>-P: итоги попыток
  P-->>-U: таблица по конфигам, матрица задач, дифф двух версий
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`evals.configs`](../database.md#evalsconfigs) | читает, пишет | Конфиги агента; правка меняет только будущие прогоны. |
| [`evals.runs`](../database.md#evalsruns) | читает, пишет | Прогон: задачи, копии конфигов, повторы, статус, ссылка на Actions. |
| [`evals.run_tasks`](../database.md#evalsrun_tasks) | читает, пишет | Текст задачи и полные файлы эталона до и после. |
| [`evals.trials`](../database.md#evalstrials) | читает, пишет | Попытка: статус, итог, судья, файлы агента до и после, лог. |

## Правила

- **Прогон хранит копию конфига.** Правка или архив конфига не меняет прошлые прогоны, а workflow берёт настройки из копии, а не из `evals.configs`.
- **Не больше 30 попыток в прогоне и один идущий прогон.** Идущий — queued или running, созданный не раньше 12 часов назад (`ACTIVE_RUN_HOURS`): зависший прогон перестаёт мешать новым через 12 часов. Проверяет `EvalRuns.create`, второй запуск workflow ждёт в `concurrency: evals`.
- **Дифф строится в браузере из полных файлов.** Для эталона и каждой попытки хранится текст файла до и после (до 300 000 символов, двоичные пропускаются), поэтому сравнить можно любые две версии одной задачи: исходный код, эталон, любую попытку.
- **Все страницы `/evals` за паролем.** `proxy.ts` пускает только с `EVALS_PASSWORD` в Basic Auth; без переменной раздел закрыт целиком.
- **Workflow пишет в базу по `EVALS_DATABASE_URL`** через `apps/web/scripts/evals-ci.ts`: попытка видна на странице сразу после конца, не дожидаясь отчёта.
- **Конфиг меняет рабочую копию агента так:** источник корневого AGENTS.md, AGENTS.md пакетов и skills (`main`, как в задаче, нет), затем выключенные skills, затем свои файлы (текст или удаление).

## Код

- `apps/web/src/app/evals/page.tsx` — список прогонов.
- `apps/web/src/app/evals/new/page.tsx` — новый прогон: задачи, конфиги, повторы, цена.
- `apps/web/src/app/evals/runs/[id]/page.tsx` — итог прогона и матрица задач.
- `apps/web/src/app/evals/trials/[id]/page.tsx` — попытка: условия зачёта, дифф, судья, проверки, лог.
- `apps/web/src/app/evals/configs/page.tsx` — карточки конфигов.
- `apps/web/src/app/evals/configs/[name]/page.tsx` — редактор конфига и сравнение с другим.
- `apps/web/src/app/evals/configs/new/page.tsx` — новый конфиг копией существующего.
- `apps/web/src/app/evals/layout.tsx` — навигация раздела.
- `.github/workflows/evals.yml` — прогон в GitHub Actions.
