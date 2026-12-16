# Эвалы агента

Человек в разделе `/evals` выбирает смерженные задачи и конфиги агента и запускает прогон: workflow `evals.yml` в GitHub Actions заново решает задачи агентом и оценивает решения тестами и моделью-судьёй, а страница показывает итог, каждую попытку и диффы.

## Сценарий

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
  participant U as Пользователь сайта
  participant P as page /evals
  participant A as server action launchRun
  participant S as server action saveConfig
  participant C as server action cancelRun
  participant E as EvalConfigs
  participant DB as Db
  participant G as GitHub API
  participant W as GitHub Actions evals.yml
  U->>P: открыть /evals с паролем EVALS_PASSWORD
  alt пароль не задан или неверный
    P-->>U: 401
  else пароль верный
    P-->>U: список прогонов
    U->>A: с /evals/new: задачи, конфиги, повторы, ветка
    alt попыток 0 или больше 30
      A-->>U: отказ с причиной
    else попыток от 1 до 30
      A->>G: GET runs evals.yml in_progress и queued
      G-->>A: сколько прогонов идёт
      alt идёт другой прогон
        A-->>U: отказ с причиной
      else прогонов нет
        A->>+E: EvalConfigs.byNames(names)
        E->>DB: SELECT eval_configs WHERE name IN names
        DB-->>E: строки конфигов
        E-->>-A: конфиги с промптами
        alt какого-то конфига нет в базе
          A-->>U: отказ «конфига нет в базе»
        else все конфиги есть
          A-)G: POST workflow_dispatch с configs_json
          A-->>U: переход на список прогонов
          G-)W: план, попытки, отчёт
        end
      end
    end
    U->>S: с /evals/configs/new: копия конфига с based_on
    alt поля неверные (configFromForm)
      S-->>U: ошибка в форме
    else поля верные
      S->>E: EvalConfigs.insert(config)
      E->>DB: INSERT eval_configs
      alt запись не прошла
        DB-->>E: SqlError
        E-->>S: SqlError
        S-->>U: ошибка в форме
      else записано
        DB-->>E: строка записана
        E-->>S: готово
        S-->>U: переход на страницу конфига
      end
    end
    loop пока прогон идёт, раз в 15 с
      U->>+P: страница прогона
      P->>G: GET jobs прогона, refs/evals, artifacts
      G-->>P: фазы попыток, result.json готовых
      P-->>-U: итог, цифры по конфигам, кружки попыток
      opt прогон идёт, «Остановить»
        U->>C: id прогона
        C-)G: POST actions/runs/{id}/cancel
        C-->>U: страница прогона заново
      end
    end
    U->>+P: страница попытки
    P->>G: GET .eval/*, commits и contents по sha
    G-->>P: лог, тесты, судья, файлы до и после
    P-->>-U: чек-лист зачёта и дифф с эталоном
  end
```

## Данные

| Таблица | Как | Зачем |
| --- | --- | --- |
| [`eval_configs`](../database.md#eval_configs) | читает, пишет | Конфиги агента: модель, правила, инструменты, промпт. Новый конфиг — новая строка, старые не меняются. |

## Правила

- **Весь раздел за паролем.** `src/proxy.ts` требует Basic Auth с паролем `EVALS_PASSWORD` на `/evals` и вложенных путях; переменная не задана или пуста — 401 всем, сравнение за постоянное время.
- **Токен GitHub только на сервере.** `GITHUB_DISPATCH_TOKEN` читает сервис `EvalsGitHub`; в браузер попадают только готовые данные и HTML диффа.
- **Не больше 30 попыток и один прогон за раз.** Сервер проверяет оба условия до запуска, а workflow — ещё раз: `plan.ts` отказывает при `задачи × конфиги × повторы > 30`, `concurrency: evals` ставит второй прогон в очередь.
- **Конфиг неизменяем.** Правка — копия с новым именем и `based_on`; так старый прогон показывает ровно те настройки, с которыми шёл. Workflow получает конфиги целиком в `configs_json`, поэтому ветка запуска должна содержать этот вход.
- **Попытку видно сразу, детали — после прогона.** Фаза берётся из шагов задания Actions, итог — из артефакта `eval-<задача>-<конфиг>-<повтор>`; дифф, лог и тесты лежат в `refs/evals/…`, а их пишет только job отчёта в конце, чтобы у агента не было токена на запись.
- **Дифф с эталоном считается по файлам.** Берутся файлы эталонного PR и файлы агента, содержимое на двух sha сравнивается построчно; не больше 60 файлов.

## Код

- `apps/web/src/proxy.ts` — пароль на `/evals`.
- `apps/web/src/app/evals` — страницы раздела, server actions и запросы к GitHub.
- `apps/web/src/app/evals/evals-configs.ts` — сервис `EvalConfigs` таблицы `eval_configs`.
- `packages/database/src/schema/eval-config` — таблица `eval_configs`.
- `.github/workflows/evals.yml` — прогон: план, попытки, отчёт.
- `evals/src/config.ts`, `evals/src/plan.ts` — конфиги из запроса и лимит попыток.
- `evals/src/config-rules.ts` — имя конфига, плейсхолдеры промпта и лимит попыток: их проверяют и формы веба, и workflow.
- `evals/src/pass-rules.ts` — условия зачёта: их берёт чек-лист попытки и `verdict.ts`.
- `evals/src/run-agent.ts` — промпт агента из поля `prompt` конфига, иначе `prompt.md`.
