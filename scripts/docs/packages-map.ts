import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from './paths.ts';

type WorkspacePackage = {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly layer: string;
  readonly dependencies: readonly string[];
};

type PackageJson = {
  readonly name: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
};

type TurboJson = {
  readonly tags?: readonly string[];
};

const WORKSPACE_DIRS = ['apps', 'packages'];
const LAYERS = [
  'app',
  'orchestration',
  'pipeline',
  'domain',
  'infra',
  'tooling',
];
const TOOLING_LAYER = 'tooling';
const START_MARKER = '<!-- generated:packages:start -->';
const END_MARKER = '<!-- generated:packages:end -->';

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as T;
}

function nodeIdOf(name: string): string {
  return name.replace(/^@[^/]+\//u, '').replaceAll(/[^\w]/gu, '_');
}

function workspacePackages(): readonly WorkspacePackage[] {
  const paths = WORKSPACE_DIRS.flatMap((dir) =>
    readdirSync(join(ROOT, dir), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${dir}/${entry.name}`)
      .filter((path) => existsSync(join(ROOT, path, 'package.json'))),
  ).toSorted();
  const packages = paths.map((path) => {
    const packageJson = readJson<PackageJson>(`${path}/package.json`);
    const layers = readJson<TurboJson>(`${path}/turbo.json`).tags ?? [];
    const [layer] = layers;
    if (layers.length !== 1 || layer === undefined || !LAYERS.includes(layer)) {
      throw new Error(
        `${path}/turbo.json: нужен ровно один тег слоя из ${LAYERS.join(', ')}`,
      );
    }
    return {
      id: nodeIdOf(packageJson.name),
      name: packageJson.name,
      path,
      layer,
      dependencies: Object.keys({
        ...packageJson.dependencies,
        ...packageJson.devDependencies,
      }),
    };
  });
  const names = new Set(packages.map((workspace) => workspace.name));
  return packages.map((workspace) => ({
    ...workspace,
    dependencies: workspace.dependencies
      .filter((name) => names.has(name))
      .toSorted(),
  }));
}

export function renderPackagesMap(): string {
  const packages = workspacePackages();
  const byName = new Map(
    packages.map((workspace) => [workspace.name, workspace]),
  );
  const layers = LAYERS.flatMap((layer) => {
    const members = packages.filter((workspace) => workspace.layer === layer);
    if (members.length === 0) return [];
    return [
      `  subgraph layer_${layer}["${layer}"]`,
      ...members.map(
        (workspace) =>
          `    ${workspace.id}["${workspace.name}<br>${workspace.path}"]`,
      ),
      '  end',
    ];
  });
  const edges = packages.flatMap((workspace) =>
    workspace.dependencies.flatMap((name) => {
      const target = byName.get(name);
      if (target === undefined || target.layer === TOOLING_LAYER) return [];
      return [`  ${workspace.id} --> ${target.id}`];
    }),
  );
  return [
    '```mermaid',
    'flowchart TD',
    ...layers,
    ...edges,
    '```',
    '',
    'Пакеты `tooling` — общие конфиги форматтера, линтера и TypeScript: от них зависят все пакеты, поэтому стрелки к ним не рисуются.',
  ].join('\n');
}

export function withPackagesMap(mapDoc: string, packagesMap: string): string {
  const start = mapDoc.indexOf(START_MARKER);
  const end = mapDoc.indexOf(END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(
      `В map.md нет пары маркеров ${START_MARKER} и ${END_MARKER}`,
    );
  }
  return `${mapDoc.slice(0, start + START_MARKER.length)}\n${packagesMap}\n${mapDoc.slice(end)}`;
}
