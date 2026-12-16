import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

import { Node, Project, ts } from 'ts-morph';

import { APP_ROUTES_DIR, isUnder } from './paths.ts';
import { isShared } from './shared.ts';

const ENTRY_NAMES = new Set([
  'page.tsx',
  'layout.tsx',
  'route.ts',
  'loading.tsx',
  'error.tsx',
  'not-found.tsx',
  'template.tsx',
  'default.tsx',
]);

const TEST_FILE = /(\.test|\.test-utils)\.tsx?$|\/spec\//u;

export type Reach = {
  readonly entryPoints: readonly string[];
  readonly services: readonly string[];
  readonly filesOf: (entryPoint: string) => ReadonlySet<string>;
  readonly unreachable: readonly string[];
};

type Repo = {
  readonly root: string;
  readonly sourceDirs: readonly string[];
  readonly scriptDirs: readonly string[];
};

export function isEntryPoint(path: string): boolean {
  return (
    path.startsWith(`${APP_ROUTES_DIR}/`) &&
    ENTRY_NAMES.has(path.split('/').at(-1) ?? '')
  );
}

function existingDirs(root: string, subdir: string): readonly string[] {
  const packages = join(root, 'packages');
  const names = existsSync(packages) ? readdirSync(packages) : [];
  return [
    `apps/web/${subdir}`,
    ...names.map((name) => `packages/${name}/${subdir}`),
  ].filter((dir) => existsSync(join(root, dir)));
}

function repoOf(root: string): Repo {
  return {
    root,
    sourceDirs: existingDirs(root, 'src'),
    scriptDirs: existingDirs(root, 'scripts'),
  };
}

function isBarrel(file: Node): boolean {
  return (
    Node.isSourceFile(file) &&
    file
      .getStatements()
      .every(
        (statement) =>
          Node.isExportDeclaration(statement) &&
          statement.getModuleSpecifier() !== undefined,
      )
  );
}

function projectOf(repo: Repo): Project {
  const project = new Project({
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2024,
      jsx: ts.JsxEmit.Preserve,
      allowImportingTsExtensions: true,
      resolveJsonModule: true,
      noEmit: true,
      skipLibCheck: true,
      baseUrl: join(repo.root, 'apps/web'),
      paths: { '@/*': ['./src/*'] },
    },
  });
  for (const dir of [...repo.sourceDirs, ...repo.scriptDirs]) {
    project.addSourceFilesAtPaths([
      join(repo.root, dir, '**/*.{ts,tsx}'),
      `!${join(repo.root, dir, '**/node_modules/**')}`,
    ]);
  }
  return project;
}

function relativePath(repo: Repo, node: Node): string {
  return relative(repo.root, node.getSourceFile().getFilePath());
}

function inRepoSource(repo: Repo, path: string): boolean {
  return (
    !path.startsWith('..') &&
    !path.includes('node_modules/') &&
    [...repo.sourceDirs, ...repo.scriptDirs].some((dir) => isUnder(path, dir))
  );
}

function referencedDeclarations(
  repo: Repo,
  root: Node,
  cache: Map<Node, readonly Node[]>,
): readonly Node[] {
  const cached = cache.get(root);
  if (cached !== undefined) return cached;
  const found = new Set<Node>();
  const rootFile = root.getSourceFile();
  root.forEachDescendant((node) => {
    if (!Node.isIdentifier(node)) return;
    const parent = node.getParent();
    const symbol = Node.isShorthandPropertyAssignment(parent)
      ? parent.getValueSymbol()
      : node.getSymbol();
    if (symbol === undefined) return;
    const target = symbol.isAlias()
      ? (symbol.getAliasedSymbol() ?? symbol)
      : symbol;
    for (const declaration of target.getDeclarations()) {
      const sameFileInside =
        declaration.getSourceFile() === rootFile &&
        declaration.getPos() >= root.getPos() &&
        declaration.getEnd() <= root.getEnd();
      if (sameFileInside || !inRepoSource(repo, relativePath(repo, declaration))) {
        continue;
      }
      found.add(declaration);
    }
  });
  const result = [...found];
  cache.set(root, result);
  return result;
}

function walk(
  repo: Repo,
  roots: readonly Node[],
  stopAt: (path: string) => boolean,
  cache: Map<Node, readonly Node[]>,
): ReadonlySet<string> {
  const files = new Set<string>();
  const seen = new Set<Node>();
  const queue = [...roots];
  while (queue.length > 0) {
    const node = queue.pop();
    if (node === undefined || seen.has(node)) continue;
    seen.add(node);
    const path = relativePath(repo, node);
    files.add(path);
    if (!roots.includes(node) && stopAt(path)) continue;
    queue.push(...referencedDeclarations(repo, node, cache));
  }
  return files;
}

function serviceNames(repo: Repo, project: Project): readonly string[] {
  return project
    .getSourceFiles()
    .map((file) => ({ file, path: relativePath(repo, file) }))
    .filter(({ path }) => repo.sourceDirs.some((dir) => isUnder(path, dir)))
    .filter(({ path }) => !TEST_FILE.test(path))
    .flatMap(({ file }) => file.getClasses())
    .filter((declaration) =>
      declaration
        .getHeritageClauses()
        .some((clause) => clause.getText().includes('Context.Service')),
    )
    .map((declaration) => declaration.getName() ?? '')
    .filter((name) => name !== '')
    .toSorted();
}

export function traceReach(
  root: string,
  sharedPaths: readonly string[],
): Reach {
  const repo = repoOf(root);
  const project = projectOf(repo);
  const isSharedPath = (path: string): boolean => isShared(path, sharedPaths);
  const files = project
    .getSourceFiles()
    .map((file) => ({ file, path: relativePath(repo, file) }))
    .filter(({ path }) => !TEST_FILE.test(path));
  const entryPoints = files
    .map(({ path }) => path)
    .filter(isEntryPoint)
    .toSorted();
  const cache = new Map<Node, readonly Node[]>();
  const byEntry = new Map<string, ReadonlySet<string>>();
  for (const entry of entryPoints) {
    const sourceFile = project.getSourceFileOrThrow(join(root, entry));
    byEntry.set(entry, walk(repo, [sourceFile], isSharedPath, cache));
  }
  const sharedRoots = files
    .filter(
      ({ path }) =>
        isSharedPath(path) ||
        repo.scriptDirs.some((dir) => isUnder(path, dir)),
    )
    .map(({ file }) => file);
  const covered = new Set(walk(repo, sharedRoots, () => false, cache));
  for (const reached of byEntry.values()) {
    for (const path of reached) covered.add(path);
  }
  const unreachable = files
    .filter(
      ({ file, path }) =>
        repo.sourceDirs.some((dir) => isUnder(path, dir)) &&
        !covered.has(path) &&
        !isBarrel(file),
    )
    .map(({ path }) => path)
    .toSorted();
  return {
    entryPoints,
    services: serviceNames(repo, project),
    filesOf: (entryPoint) =>
      new Set(
        [...(byEntry.get(entryPoint) ?? [])].filter(
          (path) => !isSharedPath(path),
        ),
      ),
    unreachable,
  };
}
