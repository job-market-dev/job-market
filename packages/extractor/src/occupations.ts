import type { OccupationRow } from '@job-market/db';

export type OccupationNode = Readonly<
  Pick<OccupationRow, 'id' | 'parentId' | 'name' | 'description'>
> & {
  readonly archived?: boolean;
};

const ROOT = 'root';
const PATH_SEPARATOR = ' › ';

function activeInPathOrder(
  tree: readonly OccupationNode[],
): readonly OccupationNode[] {
  const children = new Map<string | null, OccupationNode[]>();
  for (const node of tree) {
    if (node.archived === true) continue;
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  const visit = (node: OccupationNode): readonly OccupationNode[] => [
    node,
    ...(children.get(node.id) ?? [])
      .toSorted((a, b) => a.id.localeCompare(b.id))
      .flatMap((child) => visit(child)),
  ];
  const root = (children.get(null) ?? []).find((node) => node.id === ROOT);
  return root === undefined ? [] : visit(root);
}

export function occupationEnum(
  tree: readonly OccupationNode[],
): readonly string[] {
  return activeInPathOrder(tree).map((node) => node.id);
}

export function ancestors(
  tree: readonly OccupationNode[],
  id: string,
): readonly string[] {
  const byId = new Map(tree.map((node) => [node.id, node]));
  const result: string[] = [];
  let parent = byId.get(id)?.parentId ?? null;
  while (parent !== null && !result.includes(parent)) {
    result.push(parent);
    parent = byId.get(parent)?.parentId ?? null;
  }
  return result;
}

export function isLeaf(tree: readonly OccupationNode[], id: string): boolean {
  return !activeInPathOrder(tree).some((node) => node.parentId === id);
}

export function occupationsPrompt(tree: readonly OccupationNode[]): string {
  return activeInPathOrder(tree)
    .map((node) => {
      const path = [...ancestors(tree, node.id).toReversed(), node.id].filter(
        (id) => id !== ROOT,
      );
      return `${path.length === 0 ? ROOT : path.join(PATH_SEPARATOR)} — ${node.description}`;
    })
    .join('\n');
}
