import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { configFromForm, launchFromForm } from '../evals-forms.ts';

type Field = readonly [string, string];

function formOf(fields: readonly Field[]): FormData {
  const form = new FormData();
  for (const [key, value] of fields) form.append(key, value);
  return form;
}

const validConfig: readonly Field[] = [
  ['name', ' no-skills '],
  ['description', 'Без skills'],
  ['model', 'opus'],
  ['effort', ''],
  ['agentsMdRoot', 'main'],
  ['agentsMdPackages', 'base'],
  ['skills', 'none'],
  ['allowedTools', 'Read\n\n  Edit  \n'],
  ['prompt', '{{issue}}\n{{instruction}}'],
  ['basedOn', 'baseline'],
];

function configWith(key: string, value: string): FormData {
  return formOf(
    validConfig.map(([field, current]): Field =>
      field === key ? [field, value] : [field, current],
    ),
  );
}

describe('launchFromForm', () => {
  test('collects tasks, configs, repeats and branch', () => {
    assert.deepEqual(
      launchFromForm(
        formOf([
          ['tasks', 'a'],
          ['tasks', ''],
          ['tasks', 'b'],
          ['configs', 'baseline'],
          ['repeats', ' 3 '],
          ['branch', ' feature '],
        ]),
      ),
      {
        tasks: ['a', 'b'],
        configs: ['baseline'],
        repeats: 3,
        branch: 'feature',
      },
    );
  });

  test('an empty branch means main', () => {
    assert.equal(launchFromForm(formOf([['branch', '  ']])).branch, 'main');
  });
});

describe('configFromForm', () => {
  test('a valid form becomes a config with trimmed fields', () => {
    assert.deepEqual(configFromForm(formOf(validConfig)), {
      name: 'no-skills',
      description: 'Без skills',
      model: 'opus',
      effort: null,
      agentsMdRoot: 'main',
      agentsMdPackages: 'base',
      skills: 'none',
      allowedTools: ['Read', 'Edit'],
      prompt: '{{issue}}\n{{instruction}}',
      basedOn: 'baseline',
    });
  });

  test('a filled effort and an empty parent are kept as they are', () => {
    const config = configFromForm(
      formOf([
        ...validConfig.filter(
          ([field]) => field !== 'effort' && field !== 'basedOn',
        ),
        ['effort', 'high'],
        ['basedOn', ''],
      ]),
    );
    assert.equal(typeof config === 'string' ? config : config.effort, 'high');
    assert.equal(typeof config === 'string' ? config : config.basedOn, null);
  });

  test('a name that is not lowercase latin is refused', () => {
    assert.equal(
      configFromForm(configWith('name', 'No Skills')),
      'Имя — латинские буквы в нижнем регистре, цифры и дефис, например no-skills.',
    );
  });

  test('an unknown source is refused', () => {
    assert.equal(
      configFromForm(configWith('skills', 'elsewhere')),
      'Выбери, откуда брать AGENTS.md и skills.',
    );
  });

  test('a config without tools is refused', () => {
    assert.equal(
      configFromForm(configWith('allowedTools', ' \n ')),
      'Нужен хотя бы один инструмент.',
    );
  });

  test('a prompt without a placeholder names the missing one', () => {
    assert.equal(
      configFromForm(configWith('prompt', '{{issue}}')),
      'В промпте нет {{instruction}}: туда подставляются текст задачи и инструкция.',
    );
  });
});
