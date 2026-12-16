import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

const appDir = join(import.meta.dirname, '..');
const repoDir = join(appDir, '..', '..');

function probe(env: Record<string, string>): string {
  const result = spawnSync(process.execPath, ['--env-file=.env.test', 'src/eval-hidden-log-probe.ts'], {
    cwd: appDir,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return `${result.stdout}\n${result.stderr}`;
}

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: repoDir, encoding: 'utf8' })
    .split('\n')
    .filter((path) => path && !path.includes('eval-hidden'));
}

describe('standard Effect logger (issue #34)', () => {
  test('production writes JSON lines with the annotations', () => {
    const output = probe({ NODE_ENV: 'production', LOG_LEVEL: 'Info' });
    const line = output.split('\n').find((item) => item.includes('eval-info-marker'));
    assert.ok(line, output);
    const record = JSON.parse(line) as Record<string, unknown>;
    assert.ok(JSON.stringify(record).includes('eval-probe'), line);
  });

  test('other environments write pretty, not JSON', () => {
    const output = probe({ NODE_ENV: 'development', LOG_LEVEL: 'Info' });
    const line = output.split('\n').find((item) => item.includes('eval-info-marker'));
    assert.ok(line, output);
    assert.throws(() => JSON.parse(line));
  });

  test('LOG_LEVEL sets the minimum level, Info by default', () => {
    const warning = probe({ NODE_ENV: 'production', LOG_LEVEL: 'Warn' });
    assert.ok(!warning.includes('eval-info-marker'), warning);
    assert.ok(warning.includes('eval-warning-marker'), warning);
    const env = { ...process.env, NODE_ENV: 'production' };
    delete env.LOG_LEVEL;
    const byDefault = probe(env as Record<string, string>);
    assert.ok(byDefault.includes('eval-info-marker'), byDefault);
  });

  test('packages/logger is gone and nothing refers to it', () => {
    assert.equal(existsSync(join(repoDir, 'packages/logger')), false);
    const sources = trackedFiles().filter(
      (path) =>
        /(^|\/)(package\.json|AGENTS\.md|README\.md|next\.config\.ts|\.oxlintrc\.json|base\.json)$/.test(path) ||
        (/^(apps|packages)\//.test(path) && /\.(ts|tsx)$/.test(path)),
    );
    const offenders = sources.filter((path) => readFileSync(join(repoDir, path), 'utf8').includes('@job-market/logger'));
    assert.deepEqual(offenders, []);
  });

  test('pino and pino-pretty left the lockfile', () => {
    const lock = readFileSync(join(repoDir, 'pnpm-lock.yaml'), 'utf8');
    assert.ok(!/^\s+pino(-pretty)?@/m.test(lock) && !/^\s+'?pino(-pretty)?'?:/m.test(lock));
  });

  test('HTTP request logging is removed', () => {
    assert.equal(existsSync(join(appDir, 'src/request-logging.ts')), false);
    assert.equal(existsSync(join(appDir, 'src/instrumentation.ts')), false);
    const pkg = readFileSync(join(appDir, 'package.json'), 'utf8');
    assert.ok(!pkg.includes('@opentelemetry/'), 'no @opentelemetry dependencies');
    assert.ok(!readFileSync(join(appDir, 'next.config.ts'), 'utf8').includes('incomingRequests'));
  });
});
