import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';

export const evalsDir = join(import.meta.dirname, '..');
export const repoDir = join(evalsDir, '..');

export type ShellResult = {
  readonly code: number;
  readonly output: string;
  readonly seconds: number;
};

export type Exec = (
  command: string,
  options: {
    readonly cwd: string;
    readonly env?: Record<string, string>;
    readonly timeoutSeconds?: number;
  },
) => ShellResult;

export const execLocal: Exec = (command, options) => {
  const started = Date.now();
  const result = spawnSync('bash', ['-c', command], {
    cwd: options.cwd,
    encoding: 'utf8',
    env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1', ...options.env },
    timeout: (options.timeoutSeconds ?? 900) * 1000,
    maxBuffer: 256 * 1024 * 1024,
  });
  return {
    code: result.status ?? 124,
    output: `${result.stdout}${result.stderr}`,
    seconds: Math.round((Date.now() - started) / 1000),
  };
};

export function git(
  cwd: string,
  args: readonly string[],
  input?: string,
): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    input,
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

export function tail(text: string, lines = 80): string {
  return text.split('\n').slice(-lines).join('\n');
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}
