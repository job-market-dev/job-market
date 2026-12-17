import type { ConfigSnapshot, EvalConfigSettings } from '../config/schemas.ts';
import type { TrialRecord, TrialResult } from '../trial/schemas.ts';

export const settingsFixture: EvalConfigSettings = {
  model: 'opus',
  effort: null,
  prompt: 'Задача {{issue}}\n\n{{instruction}}',
  append_system_prompt: null,
  agents_md_root: 'main',
  agents_md_packages: 'base',
  skills: 'main',
  skills_disabled: [],
  files: [],
  allowed_tools: ['Read', 'Edit'],
  disallowed_tools: [],
};

export function configFixture(name: string): ConfigSnapshot {
  return { name, description: `конфиг ${name}`, settings: settingsFixture };
}

export function resultFixture(
  overrides: Partial<TrialResult> = {},
): TrialResult {
  return {
    task: '138',
    config: 'current',
    repeat: 1,
    issue: 136,
    title: 'Выдача вакансий',
    base_sha: 'a'.repeat(40),
    reference_sha: 'b'.repeat(40),
    config_snapshot: configFixture('current'),
    model: 'claude-opus-5-5',
    cli_version: '2.1.345',
    agent_status: 'done',
    agent_reason: null,
    num_turns: 20,
    cost_usd: 2,
    duration_s: 600,
    hidden_tests: { ok: true, passed: 3, failed: 0, total: 3 },
    p2p: { ok: true, passed: 10, failed: 0, total: 10 },
    checks: {
      types: 'ok',
      lint: 'ok',
      effect_patterns_new: 0,
      effect_patterns_new_findings: [],
    },
    layer_conflicts: [],
    answer_search_hits: [],
    judge: ['J1', 'J2', 'J3', 'J4', 'L']
      .map((question) => ({
        question,
        answer: question === 'L' ? 'нет' : 'да',
        reason: 'так',
        unsure: false,
        votes: [],
      }))
      .concat([
        {
          question: 'J5',
          answer: '4',
          reason: 'норм',
          unsure: false,
          votes: [],
        },
      ]),
    verdict: 'passed',
    flags: [],
    ...overrides,
  };
}

export function recordFixture(result: TrialResult): TrialRecord {
  return {
    result,
    files: [{ path: 'a.ts', before: '1\n', after: '2\n', skipped: null }],
    log: [{ kind: 'text', title: 'агент', text: 'Готово' }],
    outputs: { prompt: 'p', tests: 't', checks: 'c' },
  };
}
