import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

import { documentedTableNames } from '../../packages/database/scripts/database-doc.ts';
import { readFeatureDocs } from './feature-docs.ts';
import { ROOT } from './paths.ts';
import { isEntryPoint, traceReach } from './reach.ts';
import { readSharedPaths } from './shared.ts';
import { featuresOfFiles } from './structure.ts';

type AffectedFeature = {
  readonly page: string;
  readonly changed: readonly string[];
  readonly files: readonly string[];
};

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'origin/main' },
    json: { type: 'boolean', default: false },
  },
});

const changed = execFileSync(
  'git',
  ['diff', '--name-only', `${values.base}...HEAD`],
  { cwd: ROOT, encoding: 'utf8' },
)
  .split('\n')
  .filter((line) => line !== '');

const errors: string[] = [];
const features = readFeatureDocs(new Set(documentedTableNames()), errors);
const reach = traceReach(readSharedPaths(errors));
const hits = featuresOfFiles(features, reach, changed);

const affected: readonly AffectedFeature[] = features
  .filter((feature) => hits.has(feature.path))
  .map((feature) => ({
    page: feature.path,
    changed: hits.get(feature.path) ?? [],
    files: [
      ...new Set(
        feature.codePaths.flatMap((codePath) =>
          isEntryPoint(codePath) ? [...reach.filesOf(codePath)] : [codePath],
        ),
      ),
    ].toSorted(),
  }));

if (values.json) {
  console.log(JSON.stringify(affected, undefined, 2));
} else if (affected.length === 0) {
  console.log(`PR не затрагивает ни одну фичу (база ${values.base})`);
} else {
  for (const feature of affected) {
    console.log(`${feature.page}\n  изменено: ${feature.changed.join(', ')}`);
  }
}
