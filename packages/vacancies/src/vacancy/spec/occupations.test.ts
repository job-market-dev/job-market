import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  occupationLeavesOf,
  resolvedOccupationId,
} from '../internal/occupations.ts';
import type { OccupationNode } from '../internal/occupations.ts';

function node(
  id: string,
  parentId: string | null,
  archivedAt: Date | null = null,
): OccupationNode {
  return {
    id,
    parentId,
    name: `Name ${id}`,
    description: `About ${id}`,
    archivedAt,
  };
}

const tree: readonly OccupationNode[] = [
  node('root', null),
  node('it', 'root'),
  node('engineering', 'it'),
  node('backend', 'engineering'),
  node('frontend', 'engineering', new Date('2026-12-01T00:00:00Z')),
  node('qa', 'it'),
  node('design', 'root'),
  node('graphic_designer', 'design', new Date('2026-12-01T00:00:00Z')),
];

describe('occupationLeavesOf', () => {
  test('lists active nodes without active children, with the path from the child of root', () => {
    assert.deepEqual(occupationLeavesOf(tree), [
      { id: 'design', path: ['Name design'], description: 'About design' },
      {
        id: 'backend',
        path: ['Name it', 'Name engineering', 'Name backend'],
        description: 'About backend',
      },
      { id: 'qa', path: ['Name it', 'Name qa'], description: 'About qa' },
    ]);
  });
});

describe('resolvedOccupationId', () => {
  for (const [name, occupationId, expected] of [
    ['a leaf', 'backend', 'backend'],
    ['a node with children', 'engineering', 'root'],
    ['root', 'root', 'root'],
    ['an archived leaf', 'frontend', 'root'],
    ['an unknown id', 'astronaut', 'root'],
    ['null', null, 'root'],
  ] as const) {
    test(`${name} resolves to ${expected}`, () => {
      assert.equal(resolvedOccupationId(tree, occupationId), expected);
    });
  }
});
