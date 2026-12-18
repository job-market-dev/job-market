import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { filePairs, parseVersion, versionKey } from '../diff-versions.ts';

const snapshot = (
  path: string,
  before: string | null,
  after: string | null,
) => ({
  path,
  before,
  after,
  skipped: null,
});

const sources = {
  reference: [
    snapshot('a.ts', 'a0', 'a-ref'),
    snapshot('ref-only.ts', null, 'r'),
  ],
  trials: new Map([
    [1, [snapshot('a.ts', 'a0', 'a-1'), snapshot('agent-only.ts', 'x0', 'x1')]],
    [2, [snapshot('a.ts', 'a0', 'a-ref')]],
  ]),
};

describe('filePairs', () => {
  test('reference against a trial shows every file either of them touched', () => {
    const pairs = filePairs(
      sources,
      { kind: 'reference' },
      { kind: 'trial', id: 1 },
    );
    assert.deepEqual(
      pairs.map(({ path, left, right, same }) => ({ path, left, right, same })),
      [
        { path: 'a.ts', left: 'a-ref', right: 'a-1', same: false },
        { path: 'agent-only.ts', left: 'x0', right: 'x1', same: false },
        { path: 'ref-only.ts', left: 'r', right: null, same: false },
      ],
    );
  });

  test('a file the trial wrote exactly like the reference is marked the same', () => {
    const [pair] = filePairs(
      sources,
      { kind: 'reference' },
      { kind: 'trial', id: 2 },
    );
    assert.equal(pair?.same, true);
  });

  test('base against a trial is what the agent changed', () => {
    const pairs = filePairs(
      sources,
      { kind: 'base' },
      { kind: 'trial', id: 1 },
    );
    assert.deepEqual(
      pairs.map(({ path, left, right }) => ({ path, left, right })),
      [
        { path: 'a.ts', left: 'a0', right: 'a-1' },
        { path: 'agent-only.ts', left: 'x0', right: 'x1' },
      ],
    );
  });

  test('two trials compare file by file', () => {
    const pairs = filePairs(
      sources,
      { kind: 'trial', id: 1 },
      { kind: 'trial', id: 2 },
    );
    assert.deepEqual(
      pairs.map(({ path, left, right }) => ({ path, left, right })),
      [
        { path: 'a.ts', left: 'a-1', right: 'a-ref' },
        { path: 'agent-only.ts', left: 'x1', right: 'x0' },
      ],
    );
  });
});

describe('versions in the address', () => {
  test('known versions round-trip, garbage is dropped', () => {
    for (const value of ['base', 'reference', 'trial-12'])
      assert.equal(versionKey(parseVersion(value) ?? { kind: 'base' }), value);
    assert.equal(parseVersion('trial-x'), null);
    assert.equal(parseVersion('main'), null);
  });
});
