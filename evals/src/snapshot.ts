import { git } from './shell.ts';

export const maxSnapshotChars = 300_000;

export type FileSnapshot = {
  readonly path: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly skipped: 'binary' | 'large' | null;
};

export type ReadAt = (revision: string, path: string) => string | null;

export function gitReader(cwd: string): ReadAt {
  return (revision, path) => {
    try {
      return git(cwd, ['show', `${revision}:${path}`]);
    } catch {
      return null;
    }
  };
}

function skippedOf(
  contents: readonly (string | null)[],
): FileSnapshot['skipped'] {
  if (contents.some((content) => content?.includes('\u0000') === true))
    return 'binary';
  if (contents.some((content) => (content?.length ?? 0) > maxSnapshotChars))
    return 'large';
  return null;
}

export function fileSnapshots(options: {
  readonly read: ReadAt;
  readonly before: string;
  readonly after: string;
  readonly paths: readonly string[];
}): FileSnapshot[] {
  return options.paths.toSorted().map((path) => {
    const before = options.read(options.before, path);
    const after = options.read(options.after, path);
    const skipped = skippedOf([before, after]);
    if (skipped !== null) return { path, before: null, after: null, skipped };
    return { path, before, after, skipped };
  });
}

export function changedPaths(
  cwd: string,
  from: string,
  to: string | null,
): string[] {
  const args = ['diff', '--name-only', '--no-renames', from];
  if (to === null) args.splice(1, 0, '--cached');
  else args.push(to);
  return git(cwd, args).split('\n').filter(Boolean);
}
