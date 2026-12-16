import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { documentedTableNames } from '../../packages/database/scripts/database-doc.ts';
import { readFeatureDocs } from './feature-docs.ts';
import { checkMermaid } from './mermaid.ts';
import { generatedPages, readPage } from './pages.ts';
import { ROOT } from './paths.ts';
import { traceReach } from './reach.ts';
import { readSharedPaths } from './shared.ts';
import { checkStructure } from './structure.ts';

function staleGeneratedErrors(): readonly string[] {
  return generatedPages()
    .filter(
      (page) =>
        !existsSync(join(ROOT, page.path)) ||
        readPage(page.path) !== page.content,
    )
    .map(
      (page) =>
        `${page.path}: сгенерированная часть не совпадает с кодом — запусти pnpm docs:generate`,
    );
}

async function docsErrors(): Promise<readonly string[]> {
  const errors: string[] = [];
  const features = readFeatureDocs(new Set(documentedTableNames()), errors);
  const sharedPaths = readSharedPaths(errors);
  return [
    ...staleGeneratedErrors(),
    ...errors,
    ...checkStructure(features, traceReach(ROOT, sharedPaths), sharedPaths),
    ...(await checkMermaid()),
  ];
}

try {
  const errors = await docsErrors();
  if (errors.length > 0) {
    console.error(
      `docs:check нашёл ошибки:\n${errors.map((error) => `- ${error}`).join('\n')}`,
    );
    process.exitCode = 1;
  } else {
    console.log('docs:check: документация совпадает с кодом');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
