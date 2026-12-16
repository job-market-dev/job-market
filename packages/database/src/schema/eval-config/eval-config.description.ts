import { describeTable } from '../../describe-table.ts';
import { evalConfigs } from './eval-config.ts';

export const evalConfigDescriptions = [
  describeTable(evalConfigs, {
    table:
      'Конфиг эвалов агента: с какой моделью, правилами проекта, инструментами и промптом агент заново решает смерженные задачи. Строка не меняется после создания: правка — новая строка с `based_on`, поэтому старые прогоны ссылаются на ровно те настройки, с которыми шли.',
    columns: {
      name: 'Имя конфига: строчные латинские буквы, цифры и дефис. Им конфиг назван в прогонах и в `refs/evals`.',
      description: 'Что проверяем этим конфигом и что делать с результатом.',
      model: 'Значение `--model` для Claude Code, например `opus` или `sonnet`.',
      effort: 'Значение `--effort`; `null` — флаг не передаётся.',
      agentsMdRoot:
        'Откуда корневой AGENTS.md в рабочей копии агента: `main` — из ветки запуска, `base` — как было на момент задачи, `none` — нет файла.',
      agentsMdPackages: 'Откуда AGENTS.md пакетов: `main`, `base` или `none`.',
      skills: 'Откуда `.claude/skills`: `main`, `base` или `none`.',
      allowedTools: 'Значение `--allowedTools`: инструменты, которые агенту можно звать.',
      prompt:
        'Промпт агента. `{{issue}}` заменяется номером issue, `{{instruction}}` — текстом задачи.',
      basedOn: 'Конфиг, копией которого создан этот; `null` — начальный.',
      createdAt: 'Когда конфиг создан.',
    },
    constraints: {
      eval_configs_name_check: 'Имя — строчные латинские буквы, цифры и дефис.',
      eval_configs_sources_check:
        'Источники AGENTS.md и skills — `main`, `base` или `none`.',
      eval_configs_prompt_check:
        'В промпте есть `{{issue}}` и `{{instruction}}`, иначе агент не получит задачу.',
      eval_configs_allowed_tools_check: 'Хотя бы один инструмент.',
      eval_configs_based_on_fkey:
        'Родитель существует; удалить конфиг, от которого сделаны копии, нельзя.',
    },
  }),
];
