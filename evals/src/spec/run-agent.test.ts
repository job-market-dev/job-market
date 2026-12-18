import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildFlags, buildPrompt, summarizeTranscript } from '../run-agent.ts';
import { configFixture } from './config.test-utils.ts';

const transcript = (result: object) =>
  [
    JSON.stringify({
      type: 'system',
      subtype: 'init',
      model: 'claude-opus-5-5',
      claude_code_version: '2.1.345',
    }),
    JSON.stringify({ type: 'assistant', message: { content: [] } }),
    JSON.stringify({
      type: 'result',
      num_turns: 12,
      total_cost_usd: 0.9,
      ...result,
    }),
  ].join('\n');

describe('run-agent', () => {
  test('the prompt is the same for current and bare', () => {
    const task = { issue: 83, instruction: 'Задача' };
    assert.equal(buildPrompt('{{issue}}: {{instruction}}', task), '83: Задача');
    assert.deepEqual(
      buildFlags(configFixture('current')).slice(0, 3),
      buildFlags(configFixture('bare')).slice(0, 3),
    );
  });

  test('no effort in the config means no --effort flag', () => {
    assert.ok(!buildFlags(configFixture('current')).includes('--effort'));
    assert.ok(
      buildFlags(configFixture('current', { effort: 'high' })).includes(
        '--effort',
      ),
    );
  });

  test('disallowed tools and the system prompt addition are passed only when set', () => {
    const plain = buildFlags(configFixture('current'));
    assert.ok(!plain.includes('--disallowedTools'));
    assert.ok(!plain.includes('--append-system-prompt'));
    const flags = buildFlags(
      configFixture('current', {
        disallowed_tools: ['WebFetch', 'Bash(rm:*)'],
        append_system_prompt: 'Пиши кратко',
      }),
    );
    assert.equal(
      flags[flags.indexOf('--disallowedTools') + 1],
      'WebFetch,Bash(rm:*)',
    );
    assert.equal(
      flags[flags.indexOf('--append-system-prompt') + 1],
      'Пиши кратко',
    );
  });

  test('allowedTools come from the config', () => {
    const flags = buildFlags(configFixture('current'));
    const value = flags[flags.indexOf('--allowedTools') + 1] ?? '';
    assert.ok(value.includes('WebFetch'));
    assert.ok(value.includes('Bash(gh:*)'));
  });

  test('a structured done answer gives status done with model, turns and cost', () => {
    const summary = summarizeTranscript(
      transcript({ structured_output: { status: 'done', reason: 'ok' } }),
      { timedOut: false, seconds: 30 },
    );
    assert.equal(summary.agent_status, 'done');
    assert.equal(summary.model, 'claude-opus-5-5');
    assert.equal(summary.num_turns, 12);
    assert.equal(summary.cost_usd, 0.9);
  });

  test('blocked, timeout and a missing result', () => {
    assert.equal(
      summarizeTranscript(
        transcript({ result: '{"status":"blocked","reason":"неясно"}' }),
        { timedOut: false, seconds: 1 },
      ).agent_status,
      'blocked',
    );
    assert.equal(
      summarizeTranscript('', { timedOut: true, seconds: 1 }).agent_status,
      'timeout',
    );
    assert.equal(
      summarizeTranscript('', { timedOut: false, seconds: 1 }).agent_status,
      'error',
    );
    assert.equal(
      summarizeTranscript(
        transcript({ is_error: true, result: 'usage limit reached' }),
        { timedOut: false, seconds: 1 },
      ).agent_status,
      'error',
    );
  });
});
