import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { comparisonOf, minutes, percentPoints } from '../evals-format.ts';

describe('evals format', () => {
  test('a difference of one trial or less counts as the same', () => {
    assert.equal(comparisonOf(2 / 3, 1 / 3, 3), 'same');
    assert.equal(comparisonOf(1, 1 / 6, 6), 'better');
    assert.equal(comparisonOf(0, 1, 6), 'worse');
    assert.equal(comparisonOf(null, 1, 6), 'same');
  });

  test('percent points carry a sign', () => {
    assert.equal(percentPoints(0.25), '+25 п.п.');
    assert.equal(percentPoints(-0.5), '−50 п.п.');
    assert.equal(percentPoints(0), '±0 п.п.');
  });

  test('duration is shown in whole minutes', () => {
    assert.equal(minutes(30), 'меньше минуты');
    assert.equal(minutes(600), '10 мин');
  });
});
