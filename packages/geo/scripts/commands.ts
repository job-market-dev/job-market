import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MIGRATIONS_FOLDER } from '@job-market/database/migrate';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const repoDir = fileURLToPath(new URL('../../..', import.meta.url));

export async function generateMigration(name: string): Promise<string> {
  await run(
    'pnpm',
    [
      '--filter',
      '@job-market/database',
      'exec',
      'drizzle-kit',
      'generate',
      '--custom',
      '--name',
      name,
    ],
    repoDir,
  ).catch((cause: unknown) => {
    throw new Error('drizzle-kit generate --custom failed', { cause });
  });

  const folders = await readdir(MIGRATIONS_FOLDER).catch((cause: unknown) => {
    throw new Error('Reading the migrations folder failed', { cause });
  });
  const last = folders.toSorted((a, b) => a.localeCompare(b)).at(-1);
  if (last?.endsWith(`_${name}`) !== true) {
    throw new Error(
      `The last migration is ${String(last)}, not the new ${name} migration`,
    );
  }
  return join(MIGRATIONS_FOLDER, last, 'migration.sql');
}

export async function formatWithOxfmt(files: readonly string[]): Promise<void> {
  await run('pnpm', ['exec', 'oxfmt', ...files], packageDir);
}

async function run(
  command: string,
  commandArgs: readonly string[],
  cwd: string,
): Promise<void> {
  const child = spawn(command, commandArgs, { cwd, stdio: 'inherit' });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  if (code !== 0)
    throw new Error(
      `${command} ${commandArgs.join(' ')} exited with ${String(code)}`,
    );
}
