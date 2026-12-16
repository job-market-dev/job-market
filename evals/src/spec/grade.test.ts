import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { newFindings, parseAstGrep } from '../grade.ts';

const finding = (file: string, rule: string, line = 1) => ({
  file,
  rule,
  line,
});

describe('grade', () => {
  test('the same violations as base plus one new → one new', () => {
    const base = Array.from({ length: 12 }, (_, index) =>
      finding(`f${index % 5}.ts`, `rule-${index}`),
    );
    const run = [...base, finding('f0.ts', 'no-promise-all')];
    assert.deepEqual(newFindings(base, run), [
      finding('f0.ts', 'no-promise-all'),
    ]);
  });

  test('a violation moved to another file counts as new', () => {
    assert.equal(
      newFindings([finding('a.ts', 'r')], [finding('b.ts', 'r')]).length,
      1,
    );
  });

  test('ast-grep stream output is parsed into file, rule and line', () => {
    const output = `${JSON.stringify({ ruleId: 'no-date-now', file: 'src/a.ts', range: { start: { line: 4 } } })}\nnot json`;
    assert.deepEqual(parseAstGrep(output, '/work'), [
      finding('src/a.ts', 'no-date-now', 5),
    ]);
  });
});
