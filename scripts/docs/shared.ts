import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { sectionsOf } from './feature-docs.ts';
import { isUnder, README_DOC, ROOT } from './paths.ts';

const SHARED_HEADING = '## Общее';

export function isShared(
  path: string,
  sharedPaths: readonly string[],
): boolean {
  return sharedPaths.some((shared) => isUnder(path, shared));
}

export function readSharedPaths(errors: string[]): readonly string[] {
  const lines =
    sectionsOf(readFileSync(join(ROOT, README_DOC), 'utf8')).find(
      (section) => section.heading === SHARED_HEADING,
    )?.lines ?? [];
  const paths = lines
    .filter((line) => line.startsWith('- '))
    .map((line) => /^- `([^`]+)`/u.exec(line)?.[1])
    .filter((path) => path !== undefined);
  if (paths.length === 0) {
    errors.push(
      `${README_DOC}: нет раздела «${SHARED_HEADING}» со списком путей в обратных кавычках`,
    );
  }
  for (const path of paths) {
    if (!existsSync(join(ROOT, path))) {
      errors.push(`${README_DOC}: в «${SHARED_HEADING}» путь ${path}, которого нет`);
    }
  }
  return paths;
}
