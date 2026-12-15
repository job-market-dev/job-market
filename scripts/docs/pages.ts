import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { renderDatabaseDoc } from '../../packages/database/scripts/database-doc.ts';
import { renderPackagesMap, withPackagesMap } from './packages-map.ts';
import { DATABASE_DOC, MAP_DOC, ROOT } from './paths.ts';

type Page = {
  readonly path: string;
  readonly content: string;
};

export function readPage(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

export function generatedPages(): readonly Page[] {
  return [
    { path: DATABASE_DOC, content: renderDatabaseDoc() },
    {
      path: MAP_DOC,
      content: withPackagesMap(readPage(MAP_DOC), renderPackagesMap()),
    },
  ];
}
