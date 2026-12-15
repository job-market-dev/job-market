import { execSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { loadConfig } from './config.ts';
import { git, repoDir } from './shell.ts';
import { loadTask } from './task.ts';
import type { ConfigSnapshot } from './types.ts';

export type Prepared = {
  readonly overlay: string;
  readonly layerPaths: readonly string[];
};

const commitEnv = {
  GIT_AUTHOR_NAME: 'eval',
  GIT_AUTHOR_EMAIL: 'eval@localhost',
  GIT_COMMITTER_NAME: 'eval',
  GIT_COMMITTER_EMAIL: 'eval@localhost',
  GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
};

function quote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

function initSingleCommit(workdir: string, message: string): void {
  rmSync(join(workdir, '.git'), { recursive: true, force: true });
  git(workdir, ['init', '-q', '-b', 'main']);
  git(workdir, ['config', 'user.name', 'eval']);
  git(workdir, ['config', 'user.email', 'eval@localhost']);
  git(workdir, ['add', '-A']);
  execSync(`git commit -q --allow-empty -m ${quote(message)}`, {
    cwd: workdir,
    env: { ...process.env, ...commitEnv },
  });
}

function tracked(workdir: string, name: string): string[] {
  return git(workdir, ['ls-files', '--', name, `**/${name}`])
    .split('\n')
    .filter(Boolean);
}

function writeFromRef(
  repo: string,
  ref: string,
  path: string,
  workdir: string,
): void {
  const target = join(workdir, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, git(repo, ['show', `${ref}:${path}`]));
}

function pathsAtRef(
  repo: string,
  ref: string,
  pathspec: readonly string[],
): string[] {
  return git(repo, ['ls-tree', '-r', '--name-only', ref, '--', ...pathspec])
    .split('\n')
    .filter(Boolean);
}

export function applyLayer(options: {
  readonly workdir: string;
  readonly config: ConfigSnapshot;
  readonly repo: string;
  readonly mainRef: string;
}): void {
  const { workdir, config, repo, mainRef } = options;
  const packageAgents = tracked(workdir, 'AGENTS.md').filter(
    (path) => path !== 'AGENTS.md',
  );
  for (const path of tracked(workdir, 'CLAUDE.md'))
    rmSync(join(workdir, path), { force: true });
  if (config.agents_md_root === 'none')
    rmSync(join(workdir, 'AGENTS.md'), { force: true });
  if (config.agents_md_root === 'main')
    writeFromRef(repo, mainRef, 'AGENTS.md', workdir);
  if (config.agents_md_packages !== 'base') {
    for (const path of packageAgents)
      rmSync(join(workdir, path), { force: true });
  }
  if (config.agents_md_packages === 'main') {
    const mainAgents = pathsAtRef(repo, mainRef, ['*/AGENTS.md']).filter(
      (path) => path !== 'AGENTS.md',
    );
    for (const path of mainAgents) writeFromRef(repo, mainRef, path, workdir);
  }
  if (config.skills !== 'base')
    rmSync(join(workdir, '.claude', 'skills'), {
      recursive: true,
      force: true,
    });
  if (config.skills === 'main') {
    for (const path of pathsAtRef(repo, mainRef, ['.claude/skills']))
      writeFromRef(repo, mainRef, path, workdir);
  }
}

export function prepareWorkdir(options: {
  readonly workdir: string;
  readonly baseSha: string;
  readonly config: ConfigSnapshot;
  readonly repo: string;
  readonly mainRef: string;
}): Prepared {
  const { workdir, baseSha, repo } = options;
  rmSync(workdir, { recursive: true, force: true });
  mkdirSync(workdir, { recursive: true });
  execSync(
    `git -C ${quote(repo)} archive ${baseSha} | tar -x -C ${quote(workdir)}`,
  );
  initSingleCommit(workdir, 'base');
  applyLayer(options);
  git(workdir, ['add', '-A']);
  const overlay = git(workdir, ['diff', '--cached', '--binary', 'HEAD']);
  const layerPaths = git(workdir, ['diff', '--cached', '--name-only', 'HEAD'])
    .split('\n')
    .filter(Boolean);
  initSingleCommit(workdir, 'Рабочая копия задачи');
  return { overlay, layerPaths };
}

function main(): void {
  const { values } = parseArgs({
    options: {
      task: { type: 'string' },
      config: { type: 'string' },
      workdir: { type: 'string' },
      out: { type: 'string' },
      'main-ref': { type: 'string', default: 'HEAD' },
    },
  });
  if (
    values.task === undefined ||
    values.config === undefined ||
    values.workdir === undefined
  ) {
    throw new Error('нужны --task, --config, --workdir [--out]');
  }
  const task = loadTask(values.task);
  const config = loadConfig(values.config);
  const prepared = prepareWorkdir({
    workdir: values.workdir,
    baseSha: task.baseSha,
    config,
    repo: repoDir,
    mainRef: values['main-ref'],
  });
  if (values.out !== undefined) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, 'overlay.diff'), prepared.overlay);
    writeFileSync(
      join(values.out, 'layer.json'),
      JSON.stringify(prepared.layerPaths, null, 2),
    );
  }
  console.log(
    `Рабочая копия ${task.id} × ${config.name}: ${values.workdir}; слой: ${prepared.layerPaths.join(', ') || 'пусто'}`,
  );
}

if (import.meta.main) main();
