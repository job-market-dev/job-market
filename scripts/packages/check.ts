import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  importProblems,
  packageProblems,
  sourceFiles,
  templatePackages,
} from './structure.ts';

const ROOT = join(import.meta.dirname, '../..');
const SOURCE_DIRS = ['apps/web/src', 'packages'];

const templates = templatePackages(ROOT);
const templateSet = new Set(templates);
const problems = [
  ...templates.flatMap((name) => packageProblems(ROOT, name)),
  ...SOURCE_DIRS.flatMap((dir) => sourceFiles(ROOT, dir)).flatMap((file) =>
    importProblems(file, readFileSync(join(ROOT, file), 'utf8'), templateSet),
  ),
];

if (problems.length > 0) {
  console.error(
    `packages:check: пакет не по шаблону модуля (AGENTS.md, «Структура модуля»):\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
  );
  process.exitCode = 1;
} else {
  console.log(`packages:check: ${templates.join(', ')} — по шаблону модуля`);
}
