import { Db, occupations } from '@job-market/db';
import type { OccupationRow } from '@job-market/db';
import { Effect } from 'effect';

type Occupation = Pick<
  OccupationRow,
  'id' | 'parentId' | 'name' | 'archivedAt'
>;

export type OccupationNode = {
  readonly value: string;
  readonly label: string;
  readonly children?: readonly OccupationNode[];
};

const ROOT = 'root';

export type OccupationTree = {
  readonly path: (id: string) => string | null;
  readonly expand: (ids: readonly string[]) => string[];
  readonly nodes: readonly OccupationNode[];
};

type Index = {
  readonly byId: ReadonlyMap<string, Occupation>;
  readonly children: ReadonlyMap<string, readonly Occupation[]>;
};

function indexTree(list: readonly Occupation[]): Index {
  const children = new Map<string, Occupation[]>();
  for (const occupation of list) {
    if (occupation.parentId === null) continue;
    const siblings = children.get(occupation.parentId) ?? [];
    siblings.push(occupation);
    children.set(occupation.parentId, siblings);
  }
  return {
    byId: new Map(list.map((occupation) => [occupation.id, occupation])),
    children,
  };
}

function pathOf({ byId }: Index, id: string): string | null {
  const names: string[] = [];
  let current = byId.get(id);
  if (current === undefined) return null;
  if (current.id === ROOT) return current.name;
  for (
    let depth = 0;
    current !== undefined && current.id !== ROOT && depth < 32;
    depth += 1
  ) {
    names.unshift(current.name);
    current =
      current.parentId === null ? undefined : byId.get(current.parentId);
  }
  return names.join(' › ');
}

function expandIds(
  { byId, children }: Index,
  ids: readonly string[],
): string[] {
  const result = new Set<string>();
  const queue = ids.filter((id) => byId.has(id));
  for (const id of queue) {
    if (result.has(id)) continue;
    result.add(id);
    if (id === ROOT) continue;
    for (const child of children.get(id) ?? []) queue.push(child.id);
  }
  return [...result];
}

function nodesOf(index: Index, parentId: string): OccupationNode[] {
  return (index.children.get(parentId) ?? [])
    .filter((occupation) => occupation.archivedAt === null)
    .toSorted((a, b) => a.name.localeCompare(b.name, 'ru'))
    .map((occupation) => {
      const nested = nodesOf(index, occupation.id);
      return nested.length === 0
        ? { value: occupation.id, label: occupation.name }
        : { value: occupation.id, label: occupation.name, children: nested };
    });
}

export const loadOccupationTree = Effect.fn('loadOccupationTree')(function* () {
  const db = yield* Db;
  const rows = yield* db
    .select({
      id: occupations.id,
      parentId: occupations.parentId,
      name: occupations.name,
      archivedAt: occupations.archivedAt,
    })
    .from(occupations);
  return buildOccupationTree(rows);
});

function buildOccupationTree(list: readonly Occupation[]): OccupationTree {
  const index = indexTree(list);
  const root = index.byId.get(ROOT);
  return {
    path: (id) => pathOf(index, id),
    expand: (ids) => expandIds(index, ids),
    nodes: [
      ...nodesOf(index, ROOT),
      ...(root === undefined ? [] : [{ value: ROOT, label: root.name }]),
    ],
  };
}
