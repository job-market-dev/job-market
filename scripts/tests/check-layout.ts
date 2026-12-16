import { execFileSync } from 'node:child_process';
import { basename, dirname } from 'node:path';

const EVAL_COMMIT_SNAPSHOTS = 'evals/tasks/';

function misplacedTests(): readonly string[] {
  return execFileSync('git', [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '*.test.ts',
      '*.test-utils.ts',
    ], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((path) => path !== '' && !path.startsWith(EVAL_COMMIT_SNAPSHOTS))
    .filter((path) => basename(dirname(path)) !== 'spec');
}

const misplaced = misplacedTests();
if (misplaced.length > 0) {
  console.error(
    `tests:check: тесты должны лежать в папке spec рядом с модулем (src/fetcher/spec/fetcher.test.ts):\n${misplaced.map((path) => `- ${path}`).join('\n')}`,
  );
  process.exitCode = 1;
} else {
  console.log('tests:check: все тесты лежат в папках spec');
}
