import { compactTranscript } from '@job-market/evals/transcript';
import { createTwoFilesPatch } from 'diff';
import { Effect, Schema } from 'effect';

import { EvalsGitHub } from './evals-github.ts';
import type { EvalResult } from './evals-model.ts';

const EVAL_DIR = '.eval/';
const MAX_FILES = 60;

const CommitFiles = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({
      filename: Schema.String,
      status: Schema.String,
      patch: Schema.optional(Schema.String),
    }),
  ),
});

export type FilePatch = {
  readonly path: string;
  readonly status: string;
  readonly patch: string;
};

function unifiedDiff(path: string, patch: string): string {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${patch}\n`;
}

function isAgentFile(path: string): boolean {
  return !path.startsWith(EVAL_DIR);
}

export const referencePaths = Effect.fn('referencePaths')(function* (
  result: EvalResult,
) {
  const github = yield* EvalsGitHub;
  const comparison = yield* github.json(
    `compare/${result.base_sha}...${result.reference_sha}`,
    CommitFiles,
    'immutable',
  );
  return comparison.files.map((file) => file.filename);
});

export const loadAgentDiff = Effect.fn('loadAgentDiff')(function* (
  sha: string,
) {
  const github = yield* EvalsGitHub;
  const commit = yield* github.json(`commits/${sha}`, CommitFiles, 'immutable');
  return commit.files
    .filter((file) => isAgentFile(file.filename))
    .map((file): FilePatch => ({
      path: file.filename,
      status: file.status,
      patch:
        file.patch === undefined ? '' : unifiedDiff(file.filename, file.patch),
    }));
});

function statusOf(before: string | null, after: string | null): string {
  if (before === null) return 'added';
  return after === null ? 'removed' : 'modified';
}

export const loadDiffBetween = Effect.fn('loadDiffBetween')(function* (
  left: string,
  right: string,
  paths: readonly string[],
) {
  const github = yield* EvalsGitHub;
  const patches = yield* Effect.forEach(
    [...new Set(paths)].toSorted().slice(0, MAX_FILES),
    (path) =>
      Effect.all(
        [github.fileIfExists(left, path), github.fileIfExists(right, path)],
        { concurrency: 2 },
      ).pipe(
        Effect.map(([before, after]): FilePatch => ({
          path,
          status: statusOf(before, after),
          patch:
            before === after
              ? ''
              : createTwoFilesPatch(
                  `a/${path}`,
                  `b/${path}`,
                  before ?? '',
                  after ?? '',
                ),
        })),
      ),
    { concurrency: 8 },
  );
  return patches.filter((patch) => patch.patch !== '');
});

export const loadTrialLogs = Effect.fn('loadTrialLogs')(function* (
  sha: string,
) {
  const github = yield* EvalsGitHub;
  const [transcript, tests, checks, prompt] = yield* Effect.all(
    [
      github.fileIfExists(sha, `${EVAL_DIR}transcript.jsonl`),
      github.fileIfExists(sha, `${EVAL_DIR}tests.log`),
      github.fileIfExists(sha, `${EVAL_DIR}checks.log`),
      github.fileIfExists(sha, `${EVAL_DIR}prompt.md`),
    ],
    { concurrency: 4 },
  );
  return {
    log: compactTranscript(transcript ?? ''),
    tests: tests ?? '',
    checks: checks ?? '',
    prompt: prompt ?? '',
  };
});

export type TrialLogs = Effect.Success<ReturnType<typeof loadTrialLogs>>;
