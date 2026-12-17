import type { AgentEvals } from '@job-market/agent-evals/client';

export type Version =
  | { readonly kind: 'base' }
  | { readonly kind: 'reference' }
  | { readonly kind: 'trial'; readonly id: number };

const VERSION_PATTERN = /^(?:base|reference|trial-(\d+))$/u;

export function parseVersion(value: string): Version | null {
  const match = VERSION_PATTERN.exec(value);
  if (match === null) return null;
  if (value === 'base') return { kind: 'base' };
  if (value === 'reference') return { kind: 'reference' };
  return { kind: 'trial', id: Number(match[1]) };
}

export function versionKey(version: Version): string {
  return version.kind === 'trial' ? `trial-${version.id}` : version.kind;
}

type Skipped = AgentEvals.FileSnapshot['skipped'];

export type FilePair = {
  readonly path: string;
  readonly left: string | null;
  readonly right: string | null;
  readonly skipped: Skipped;
  readonly same: boolean;
};

type Sources = {
  readonly reference: readonly AgentEvals.FileSnapshot[];
  readonly trials: ReadonlyMap<number, readonly AgentEvals.FileSnapshot[]>;
};

function snapshotsOf(
  sources: Sources,
  version: Version,
): readonly AgentEvals.FileSnapshot[] {
  if (version.kind === 'base') return [];
  if (version.kind === 'reference') return sources.reference;
  return sources.trials.get(version.id) ?? [];
}

function everySnapshot(sources: Sources): readonly AgentEvals.FileSnapshot[] {
  return [sources.reference, ...sources.trials.values()].flat();
}

export function filePairs(
  sources: Sources,
  left: Version,
  right: Version,
): readonly FilePair[] {
  const all = everySnapshot(sources);
  const baseOf = (path: string): string | null =>
    all.find((snapshot) => snapshot.path === path)?.before ?? null;
  const contentOf = (version: Version, path: string): string | null => {
    const own = snapshotsOf(sources, version).find(
      (snapshot) => snapshot.path === path,
    );
    return own === undefined ? baseOf(path) : own.after;
  };
  const paths = [
    ...new Set(
      [...snapshotsOf(sources, left), ...snapshotsOf(sources, right)].map(
        (snapshot) => snapshot.path,
      ),
    ),
  ].toSorted();
  return paths.map((path) => {
    const skipped =
      all.find(
        (snapshot) => snapshot.path === path && snapshot.skipped !== null,
      )?.skipped ?? null;
    const leftContent = contentOf(left, path);
    const rightContent = contentOf(right, path);
    return {
      path,
      left: leftContent,
      right: rightContent,
      skipped,
      same: skipped === null && leftContent === rightContent,
    };
  });
}

export type VersionOption = { readonly value: string; readonly label: string };
