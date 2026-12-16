import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { documentedTableNames } from '../../packages/database/scripts/database-doc.ts';
import { checkFeatureDocs } from './feature-docs.ts';
import { generatedPages, readPage } from './pages.ts';
import { ROOT } from './paths.ts';

function docsErrors(): readonly string[] {
  const staleErrors = generatedPages()
    .filter(
      (page) =>
        !existsSync(join(ROOT, page.path)) ||
        readPage(page.path) !== page.content,
    )
    .map(
      (page) =>
        `${page.path}: сгенерированная часть не совпадает с кодом — запусти pnpm docs:generate`,
    );
  return [...staleErrors, ...checkFeatureDocs(new Set(documentedTableNames()))];
}

try {
  const errors = docsErrors();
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
