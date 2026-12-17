import { describeTable } from '../../describe-table.ts';
import { evalConfigs, evalRunTasks, evalRuns, evalTrials } from './evals.ts';

export const evalsDescriptions = [
  describeTable(evalConfigs, {
    table:
      'Конфиг агента для эвалов: модель, промпт исполнителя, инструменты, AGENTS.md, skills и свои файлы рабочей копии. Правится на странице `/evals/configs`; прогон берёт копию на момент запуска.',
    columns: {
      name: 'Имя конфига: латиница в нижнем регистре, цифры и дефис. По нему конфиг виден в прогонах.',
      description:
        'Что проверяет конфиг, своими словами, сколько угодно длинно.',
      settings:
        'Настройки в формате JSON: `model`, `effort`, `prompt`, `append_system_prompt`, `agents_md_root`, `agents_md_packages`, `skills`, `skills_disabled`, `files`, `allowed_tools`, `disallowed_tools`. Форма — `EvalConfigSettings` из `@job-market/agent-evals`, её же читает `evals/src/config.ts`.',
      basedOn:
        'Из какого конфига сделана копия; для сравнения на странице конфига.',
      createdAt: 'Когда конфиг создан.',
      updatedAt: 'Когда конфиг меняли последний раз.',
      archivedAt:
        'Когда конфиг убрали из списков. Прогоны со старыми копиями остаются.',
    },
    constraints: {
      configs_name_check:
        'Имя годится для пути `refs/evals/<прогон>/<задача>/<конфиг>` и для адреса страницы.',
    },
  }),
  describeTable(evalRuns, {
    table:
      'Прогон эвалов: какие задачи, какие конфиги (копии на момент запуска) и сколько повторов. Создаёт страница `/evals/new`, дальше статус ведёт workflow Evals.',
    columns: {
      id: 'Номер прогона; он же id прогона в `refs/evals/<id>`.',
      goal: 'Что проверяем этим прогоном, своими словами.',
      status:
        '`queued` — создан и ждёт workflow, `running` — workflow взял, `finished` — все попытки дошли до конца, `failed` — workflow не смог начать.',
      tasks: 'Задачи из `evals/tasks` (номера PR).',
      repeats: 'Повторов на каждое сочетание задача × конфиг.',
      configs:
        'Копии конфигов на момент запуска: массив `{ name, description, settings }`. Поздняя правка конфига прогон не меняет.',
      baselineConfig:
        'Конфиг, с которым сравниваются остальные на странице прогона.',
      githubRunUrl: 'Запуск workflow Evals в GitHub Actions.',
      error: 'Почему прогон не начался или прервался.',
      createdAt: 'Когда прогон создан.',
      startedAt: 'Когда workflow взял прогон.',
      finishedAt: 'Когда workflow закончил прогон.',
    },
    constraints: {
      runs_status_check: 'Только известные статусы (`EVAL_RUN_STATUSES`).',
      runs_repeats_check: 'Повторов от 1 до 10.',
      runs_status_index:
        'Поиск идущих прогонов: одновременно идёт только один.',
    },
  }),
  describeTable(evalRunTasks, {
    table:
      'Задача прогона, как её видел workflow: текст для агента и файлы эталона. Пишет шаг plan workflow Evals.',
    columns: {
      runId: 'Прогон.',
      task: 'Задача (номер PR эталона).',
      issue: 'Номер issue задачи.',
      title: 'Заголовок задачи.',
      instruction: 'Текст задачи, который получил агент.',
      baseSha: 'Коммит, от которого агент начинал.',
      referenceSha: 'Коммит эталона: код сразу после мержа PR задачи.',
      referenceFiles:
        'Файлы, которые поменял эталон: массив `{ path, before, after, skipped }` с полным текстом до и после. По ним строится дифф с эталоном.',
    },
  }),
  describeTable(evalTrials, {
    table:
      'Попытка: одна задача × один конфиг × один повтор. Workflow создаёт её в очереди, отмечает начало и пишет результат сразу после конца.',
    columns: {
      id: 'Id попытки; по нему адрес страницы попытки.',
      runId: 'Прогон.',
      task: 'Задача.',
      config: 'Имя конфига из копий прогона.',
      repeat: 'Номер повтора с 1.',
      status:
        '`queued` — ждёт, `running` — агент работает, `done` — есть итог.',
      verdict:
        '`passed` — зачтена, `failed` — не зачтена, `error` — не дошла до оценки не по вине агента; есть только у `done`.',
      result:
        'Итог в формате `evals/.../result.json`: тесты, проверки, ответы судьи, цена, пометки.',
      files:
        'Файлы, которые поменял агент: массив `{ path, before, after, skipped }` с полным текстом до и после.',
      log: 'Сжатый лог агента: массив `{ kind, title, text }`.',
      outputs: 'Тексты для просмотра: промпт агента, вывод тестов и проверок.',
      jobUrl: 'Задание попытки в GitHub Actions.',
      startedAt: 'Когда агент начал.',
      finishedAt: 'Когда записан итог.',
    },
    constraints: {
      trials_run_id_task_config_repeat_unique: 'Сочетание в прогоне одно.',
      trials_status_check: 'Только известные статусы (`EVAL_TRIAL_STATUSES`).',
      trials_verdict_check: 'Только известные итоги (`EVAL_VERDICTS`).',
      trials_verdict_when_done_check: 'Итог есть ровно у законченной попытки.',
    },
  }),
];
