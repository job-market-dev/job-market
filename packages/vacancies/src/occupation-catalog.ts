import { Db, occupations } from '@job-market/database';
import type { OccupationRow } from '@job-market/database';
import { Effect } from 'effect';

const UNSORTED_OCCUPATION_ID = 'root';

export type OccupationNode = Pick<
  OccupationRow,
  'id' | 'parentId' | 'name' | 'description' | 'archivedAt'
>;

export type OccupationLeaf = {
  readonly id: string;
  readonly path: readonly string[];
  readonly description: string;
};

function leafNodesOf(
  nodes: readonly OccupationNode[],
): readonly OccupationNode[] {
  const active = nodes.filter((node) => node.archivedAt === null);
  const parentIds = new Set(active.map((node) => node.parentId));
  return active.filter(
    (node) => node.id !== UNSORTED_OCCUPATION_ID && !parentIds.has(node.id),
  );
}

function pathOf(
  leaf: OccupationNode,
  byId: ReadonlyMap<string, OccupationNode>,
): readonly string[] {
  const path: string[] = [];
  let node: OccupationNode | undefined = leaf;
  while (node !== undefined && node.id !== UNSORTED_OCCUPATION_ID) {
    path.unshift(node.name);
    node = node.parentId === null ? undefined : byId.get(node.parentId);
  }
  return path;
}

export function occupationLeavesOf(
  nodes: readonly OccupationNode[],
): readonly OccupationLeaf[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return leafNodesOf(nodes)
    .map((leaf) => ({
      id: leaf.id,
      path: pathOf(leaf, byId),
      description: leaf.description,
    }))
    .toSorted((a, b) => a.path.join('\n').localeCompare(b.path.join('\n')));
}

export function resolvedOccupationId(
  nodes: readonly OccupationNode[],
  occupationId: string | null,
): string {
  return (
    leafNodesOf(nodes).find((leaf) => leaf.id === occupationId)?.id ??
    UNSORTED_OCCUPATION_ID
  );
}

const loadOccupations = Effect.fn('loadOccupations')(function* () {
  const db = yield* Db;
  return yield* db
    .select({
      id: occupations.id,
      parentId: occupations.parentId,
      name: occupations.name,
      description: occupations.description,
      archivedAt: occupations.archivedAt,
    })
    .from(occupations);
});

export const loadOccupationLeaves = Effect.fn('loadOccupationLeaves')(
  function* () {
    return occupationLeavesOf(yield* loadOccupations());
  },
);

export const resolveOccupation = Effect.fn('resolveOccupation')(function* (
  occupationId: string | null,
) {
  return resolvedOccupationId(yield* loadOccupations(), occupationId);
});
