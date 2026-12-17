import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { trialRecord } from '../record.ts';

describe('trialRecord', () => {
  test('collects result, files, compact log and texts of one trial', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-record-'));
    writeFileSync(
      join(dir, 'result.json'),
      JSON.stringify({ verdict: 'passed' }),
    );
    writeFileSync(
      join(dir, 'files.json'),
      JSON.stringify([
        { path: 'a.ts', before: '1', after: '2', skipped: null },
      ]),
    );
    writeFileSync(
      join(dir, 'transcript.jsonl'),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Готово' }] },
      }),
    );
    writeFileSync(join(dir, 'tests.log'), 'ok 1\n');
    assert.deepEqual(trialRecord(dir), {
      result: { verdict: 'passed' },
      files: [{ path: 'a.ts', before: '1', after: '2', skipped: null }],
      log: [{ kind: 'text', title: 'агент', text: 'Готово' }],
      outputs: { prompt: '', tests: 'ok 1\n', checks: '' },
    });
  });

  test('a trial without result.json is an error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-record-'));
    assert.throws(() => trialRecord(dir), /нет result\.json/u);
  });
});
