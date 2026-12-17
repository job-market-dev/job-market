import { Schema } from 'effect';

import {
  CONFIG_NAME_PATTERN,
  EFFORTS,
  LAYER_SOURCES,
  PROMPT_PLACEHOLDERS,
} from './constants.ts';
import { filePathProblem, skillNameProblem } from './functions.ts';

const nonBlank = (message: string) =>
  Schema.String.check(
    Schema.makeFilter((text: string) => text.trim() !== '', { message }),
  );

export const LayerSource = Schema.Literals(LAYER_SOURCES);
export type LayerSource = typeof LayerSource.Type;

const Effort = Schema.Literals(EFFORTS);

const ConfigName = Schema.String.check(
  Schema.makeFilter((name: string) => CONFIG_NAME_PATTERN.test(name), {
    message:
      'Имя — латиница в нижнем регистре, цифры и дефис, до 63 символов, начинается с буквы или цифры',
  }),
);

const filePath = Schema.String.check(
  Schema.makeFilter((path: string) => filePathProblem(path) ?? true),
);

const skillName = Schema.String.check(
  Schema.makeFilter((skill: string) => skillNameProblem(skill) ?? true),
);

export const AgentFile = Schema.Struct({
  path: filePath,
  content: Schema.NullOr(Schema.String),
});
export type AgentFile = typeof AgentFile.Type;

const prompt = Schema.String.check(
  Schema.makeFilter((text: string) =>
    PROMPT_PLACEHOLDERS.every((placeholder) => text.includes(placeholder))
      ? true
      : `В промпте нужны ${PROMPT_PLACEHOLDERS.join(' и ')}: на их место встанут номер и текст задачи`,
  ),
);

export const EvalConfigSettings = Schema.Struct({
  model: nonBlank('Модель не указана'),
  effort: Schema.NullOr(Effort),
  prompt,
  append_system_prompt: Schema.NullOr(Schema.String),
  agents_md_root: LayerSource,
  agents_md_packages: LayerSource,
  skills: LayerSource,
  skills_disabled: Schema.Array(skillName),
  files: Schema.Array(AgentFile),
  allowed_tools: Schema.Array(nonBlank('Пустое имя инструмента')),
  disallowed_tools: Schema.Array(nonBlank('Пустое имя инструмента')),
});
export type EvalConfigSettings = typeof EvalConfigSettings.Type;

export const EvalConfigInput = Schema.Struct({
  name: ConfigName,
  description: Schema.String,
  basedOn: Schema.NullOr(Schema.String),
  settings: EvalConfigSettings,
});
export type EvalConfigInput = typeof EvalConfigInput.Type;

export const ConfigSnapshot = Schema.Struct({
  name: ConfigName,
  description: Schema.String,
  settings: EvalConfigSettings,
});
export type ConfigSnapshot = typeof ConfigSnapshot.Type;
