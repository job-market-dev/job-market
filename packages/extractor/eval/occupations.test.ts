import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { Db } from '@job-market/db';
import { Effect, Layer, ManagedRuntime } from 'effect';

import { OccupationTree } from '../src/occupation-tree.ts';
import type { OccupationNode } from '../src/occupations.ts';
import { loadOccupations } from './cases.ts';

const runtime = ManagedRuntime.make(
  OccupationTree.layer.pipe(Layer.provide(Db.layer)),
);

const loadTree = Effect.gen(function* () {
  const occupationTree = yield* OccupationTree;
  return yield* occupationTree.load;
});

let tree: readonly OccupationNode[] = [];

function byId(a: OccupationNode, b: OccupationNode): number {
  return a.id.localeCompare(b.id);
}

function depthUnderRoot(node: OccupationNode): number {
  const parent = tree.find((other) => other.id === node.parentId);
  return parent === undefined || parent.id === 'root'
    ? 1
    : 1 + depthUnderRoot(parent);
}

describe('occupation tree after migrations', () => {
  before(async () => {
    tree = await runtime.runPromise(loadTree);
  });

  after(async () => {
    await runtime.dispose();
  });

  test('equals the snapshot of the eval set', () => {
    assert.deepEqual(tree.toSorted(byId), loadOccupations().toSorted(byId));
  });

  test('every node under root has a description and is at most three levels deep', () => {
    for (const node of tree.filter((other) => other.id !== 'root')) {
      assert.notEqual(node.description.trim(), '', node.id);
      assert.ok(depthUnderRoot(node) <= 3, node.id);
    }
  });
});
