import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { type AffectedFeature, reviewItemsOf } from './feature-review.ts';
import { ROOT } from './paths.ts';

const { values } = parseArgs({
  options: {
    affected: { type: 'string' },
    out: { type: 'string' },
  },
});

if (values.affected !== undefined && values.out !== undefined) {
  const affected = JSON.parse(
    readFileSync(values.affected, 'utf8'),
  ) as readonly AffectedFeature[];
  const checklist = affected.map((feature) => ({
    ...feature,
    items: reviewItemsOf(
      feature.page,
      readFileSync(join(ROOT, feature.page), 'utf8'),
    ),
  }));
  writeFileSync(values.out, `${JSON.stringify(checklist, undefined, 2)}\n`);
  console.log(
    checklist
      .map((feature) => `${feature.page}: пунктов ${feature.items.length}`)
      .join('\n'),
  );
}
