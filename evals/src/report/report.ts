import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { evalsDir, git, repoDir } from '../shell.ts';
import type { HumanLabel, TrialResult } from '../types.ts';
import {
  hasCommit,
  readResult,
  trialDetail,
  trialRefs,
  type TrialRef,
} from './trials.ts';

export type ExpectedTrial = {
  readonly task: string;
  readonly config: string;
  readonly repeat: number;
  readonly job_url?: string;
};

export type ReportTrial = {
  readonly id: string;
  readonly ref: string;
  readonly sha: string;
  readonly task: string;
  readonly config: string;
  readonly repeat: number;
  readonly file: string;
  readonly result: TrialResult | null;
};

export type ReportData = {
  readonly runId: string;
  readonly generatedAt: string;
  readonly trials: readonly ReportTrial[];
  readonly missing: readonly ExpectedTrial[];
  readonly labels: readonly HumanLabel[];
};

export type ReportOptions = {
  readonly repo: string;
  readonly runId: string;
  readonly out: string;
  readonly fetch: boolean;
  readonly expected: readonly ExpectedTrial[];
  readonly labels: readonly HumanLabel[];
};

const pageDir = join(import.meta.dirname, 'page');
const diff2htmlDir = join(evalsDir, 'node_modules', 'diff2html', 'bundles');

export function trialId(
  runId: string,
  trial: Omit<ExpectedTrial, 'job_url'>,
): string {
  return `${runId}/${trial.task}/${trial.config}/${trial.repeat}`;
}

function fetchRun(repo: string, runId: string): void {
  git(repo, [
    'fetch',
    '--no-tags',
    'origin',
    `+refs/evals/${runId}/*:refs/evals/${runId}/*`,
  ]);
}

function ensureCommits(repo: string, shas: readonly string[]): void {
  const missing = [...new Set(shas)].filter((sha) => !hasCommit(repo, sha));
  if (missing.length > 0) {
    git(repo, ['fetch', '--no-tags', 'origin', ...missing]);
  }
}

export function missingTrials(
  refs: readonly Pick<TrialRef, 'task' | 'config' | 'repeat'>[],
  expected: readonly ExpectedTrial[],
): readonly ExpectedTrial[] {
  const found = new Set(
    refs.map((ref) => `${ref.task}/${ref.config}/${ref.repeat}`),
  );
  return expected.filter(
    (trial) => !found.has(`${trial.task}/${trial.config}/${trial.repeat}`),
  );
}

function dataScript(variable: string, value: unknown): string {
  const json = JSON.stringify(value).replaceAll('</', String.raw`<\/`);
  return `${variable} = ${json};\n`;
}

function writePage(out: string): void {
  mkdirSync(join(out, 'vendor'), { recursive: true });
  for (const name of ['index.html', 'app.js', 'style.css']) {
    copyFileSync(join(pageDir, name), join(out, name));
  }
  copyFileSync(
    join(diff2htmlDir, 'js', 'diff2html-ui.min.js'),
    join(out, 'vendor', 'diff2html-ui.min.js'),
  );
  copyFileSync(
    join(diff2htmlDir, 'css', 'diff2html.min.css'),
    join(out, 'vendor', 'diff2html.min.css'),
  );
  const aggregate = stripTypeScriptTypes(
    readFileSync(join(dirname(pageDir), 'aggregate.ts'), 'utf8'),
  ).replaceAll(/^export /gmu, '');
  writeFileSync(join(out, 'aggregate.js'), aggregate);
}

export function buildReport(options: ReportOptions): ReportData {
  if (options.fetch) {
    fetchRun(options.repo, options.runId);
  }
  const refs = trialRefs(options.repo, options.runId);
  const results = refs.map((ref) => readResult(options.repo, ref.sha));
  if (options.fetch) {
    ensureCommits(
      options.repo,
      results.flatMap((result) =>
        result === null ? [] : [result.base_sha, result.reference_sha],
      ),
    );
  }
  rmSync(join(options.out, 'data'), { recursive: true, force: true });
  mkdirSync(join(options.out, 'data', 'trials'), { recursive: true });
  const trials = refs.map((ref, index): ReportTrial => {
    const id = trialId(options.runId, ref);
    const file = `data/trials/${index + 1}.js`;
    const result = results[index] ?? null;
    if (result !== null) {
      const detail = trialDetail(options.repo, id, ref.sha, result);
      writeFileSync(
        join(options.out, file),
        dataScript(`window.EVAL_TRIALS[${JSON.stringify(id)}]`, detail),
      );
    }
    return { id, ...ref, file, result };
  });
  const data: ReportData = {
    runId: options.runId,
    generatedAt: new Date().toISOString(),
    trials,
    missing: missingTrials(refs, options.expected),
    labels: options.labels,
  };
  writeFileSync(
    join(options.out, 'data', 'report.js'),
    dataScript('window.EVAL_DATA', data),
  );
  writePage(options.out);
  return data;
}

function readJsonList<T>(
  path: string | undefined,
  isItem: (value: unknown) => value is T,
): readonly T[] {
  if (path === undefined || !existsSync(path)) {
    return [];
  }
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(parsed) || !parsed.every((item) => isItem(item))) {
    throw new Error(`${path}: ожидался JSON-список`);
  }
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isExpectedTrial(value: unknown): value is ExpectedTrial {
  return (
    isRecord(value) &&
    typeof value['task'] === 'string' &&
    typeof value['config'] === 'string' &&
    typeof value['repeat'] === 'number'
  );
}

function isHumanLabel(value: unknown): value is HumanLabel {
  return (
    isRecord(value) &&
    typeof value['trial'] === 'string' &&
    typeof value['question'] === 'string' &&
    typeof value['answer'] === 'string' &&
    typeof value['labeled_at'] === 'string'
  );
}

function main(): void {
  const { values } = parseArgs({
    options: {
      run: { type: 'string' },
      fetch: { type: 'boolean', default: false },
      out: { type: 'string' },
      expected: { type: 'string' },
    },
  });
  if (values.run === undefined) {
    throw new Error(
      'Использование: report.ts --run <run_id> [--fetch] [--out <dir>] [--expected <plan.json>]',
    );
  }
  const out = values.out ?? join(evalsDir, '.out', values.run);
  const data = buildReport({
    repo: repoDir,
    runId: values.run,
    out,
    fetch: values.fetch,
    expected: readJsonList(values.expected, isExpectedTrial),
    labels: readJsonList(join(evalsDir, 'human', 'labels.json'), isHumanLabel),
  });
  console.log(
    `Прогон ${data.runId}: ${data.trials.length} прогонов, нет данных — ${data.missing.length}. Страница: ${join(out, 'index.html')}`,
  );
}

if (import.meta.main) {
  main();
}
