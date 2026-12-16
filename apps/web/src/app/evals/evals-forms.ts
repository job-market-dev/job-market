import type { NewEvalConfigRow } from '@job-market/database';
import {
  EVAL_CONFIG_SOURCES,
  type EvalConfigSource,
} from '@job-market/database/values';

import type { EvalLaunch } from './evals-launch.ts';

const NAME = /^[a-z0-9][a-z0-9-]*$/u;
const PLACEHOLDERS = ['{{issue}}', '{{instruction}}'] as const;

export const SOURCE_LABEL: Readonly<Record<EvalConfigSource, string>> = {
  main: 'как сейчас в main',
  base: 'как было в момент задачи',
  none: 'без них',
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

function texts(formData: FormData, key: string): readonly string[] {
  return formData
    .getAll(key)
    .flatMap((value) =>
      typeof value === 'string' && value !== '' ? [value] : [],
    );
}

function isSource(value: string): value is EvalConfigSource {
  return EVAL_CONFIG_SOURCES.some((source) => source === value);
}

export function launchFromForm(formData: FormData): EvalLaunch {
  return {
    tasks: texts(formData, 'tasks'),
    configs: texts(formData, 'configs'),
    repeats: Number(text(formData, 'repeats')),
    branch: text(formData, 'branch') || 'main',
  };
}

function toolsOf(value: string): readonly string[] {
  return value
    .split('\n')
    .map((tool) => tool.trim())
    .filter((tool) => tool !== '');
}

export function configFromForm(formData: FormData): NewEvalConfigRow | string {
  const name = text(formData, 'name');
  if (!NAME.test(name))
    return 'Имя — латинские буквы в нижнем регистре, цифры и дефис, например no-skills.';
  const description = text(formData, 'description');
  if (description === '') return 'Опиши, чем конфиг отличается и зачем он.';
  const model = text(formData, 'model');
  if (model === '') return 'Укажи модель, например opus.';
  const sources = [
    text(formData, 'agentsMdRoot'),
    text(formData, 'agentsMdPackages'),
    text(formData, 'skills'),
  ];
  const [agentsMdRoot, agentsMdPackages, skills] = sources;
  if (
    agentsMdRoot === undefined ||
    agentsMdPackages === undefined ||
    skills === undefined ||
    !isSource(agentsMdRoot) ||
    !isSource(agentsMdPackages) ||
    !isSource(skills)
  )
    return 'Выбери, откуда брать AGENTS.md и skills.';
  const allowedTools = toolsOf(text(formData, 'allowedTools'));
  if (allowedTools.length === 0) return 'Нужен хотя бы один инструмент.';
  const prompt = text(formData, 'prompt');
  const missing = PLACEHOLDERS.filter(
    (placeholder) => !prompt.includes(placeholder),
  );
  if (missing.length > 0)
    return `В промпте нет ${missing.join(' и ')}: туда подставляются текст задачи и инструкция.`;
  const effort = text(formData, 'effort');
  const basedOn = text(formData, 'basedOn');
  return {
    name,
    description,
    model,
    effort: effort === '' ? null : effort,
    agentsMdRoot,
    agentsMdPackages,
    skills,
    allowedTools: [...allowedTools],
    prompt,
    basedOn: basedOn === '' ? null : basedOn,
  };
}
