import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generatedPages } from './pages.ts';
import { ROOT } from './paths.ts';

try {
  for (const page of generatedPages()) {
    writeFileSync(join(ROOT, page.path), page.content);
    console.log(`docs:generate: ${page.path}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
