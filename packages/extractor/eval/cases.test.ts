import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadCases, loadOccupations } from './cases.ts';

test('every case matches the format, the occupation tree and place keys', () => {
  const cases = loadCases(loadOccupations());

  assert.ok(cases.length > 0);
});
