import { Effect, Schema } from 'effect';
import { unzipSync, strFromU8 } from 'fflate';

import { EvalsGitHub } from './evals-github.ts';
import { EVALS_WORKFLOW } from './evals-links.ts';
import {
  TrialResult,
  phaseOfJob,
  runStatusOf,
  trialKeyOf,
  type EvalRun,
  type EvalRunSummary,
  type EvalTrial,
} from './evals-model.ts';

const RUNS_ON_PAGE = 30;
const JOBS_PAGES = 2;
const CONCURRENCY = 8;

const WorkflowRun = Schema.Struct({
  id: Schema.Number,
  run_number: Schema.Number,
  status: Schema.NullOr(Schema.String),
  conclusion: Schema.NullOr(Schema.String),
  created_at: Schema.String,
  head_branch: Schema.NullOr(Schema.String),
  display_title: Schema.String,
  html_url: Schema.String,
});

const WorkflowRuns = Schema.Struct({
  workflow_runs: Schema.Array(WorkflowRun),
});

const Job = Schema.Struct({
  name: Schema.String,
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  html_url: Schema.NullOr(Schema.String),
  steps: Schema.optional(
    Schema.Array(Schema.Struct({ name: Schema.String, status: Schema.String })),
  ),
});

const Jobs = Schema.Struct({ jobs: Schema.Array(Job) });

const GitRef = Schema.Struct({
  ref: Schema.String,
  object: Schema.Struct({ sha: Schema.String }),
});

const Artifacts = Schema.Struct({
  artifacts: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      name: Schema.String,
      expired: Schema.Boolean,
    }),
  ),
});

const StoredResult = Schema.fromJsonString(TrialResult);

function summaryOf(run: typeof WorkflowRun.Type): EvalRunSummary {
  return {
    id: run.id,
    number: run.run_number,
    evalId: `${run.created_at.slice(0, 10)}-${run.run_number}`,
    status: runStatusOf(run.status, run.conclusion),
    branch: run.head_branch ?? 'main',
    startedAt: run.created_at,
    title: run.display_title,
    url: run.html_url,
  };
}

export const listEvalRuns = Effect.fn('listEvalRuns')(function* () {
  const github = yield* EvalsGitHub;
  const response = yield* github.json(
    `${EVALS_WORKFLOW}/runs?per_page=${RUNS_ON_PAGE}`,
    WorkflowRuns,
    { seconds: 15 },
  );
  return response.workflow_runs.map((run) => summaryOf(run));
});

const findEvalRun = Effect.fn('findEvalRun')(function* (id: number) {
  const github = yield* EvalsGitHub;
  const run = yield* github.json(`actions/runs/${id}`, WorkflowRun, {
    seconds: 10,
  });
  return summaryOf(run);
});

const loadJobs = Effect.fn('loadJobs')(function* (id: number) {
  const github = yield* EvalsGitHub;
  const pages = yield* Effect.forEach(
    Array.from({ length: JOBS_PAGES }, (_, index) => index + 1),
    (page) =>
      github.json(`actions/runs/${id}/jobs?per_page=100&page=${page}`, Jobs, {
        seconds: 10,
      }),
    { concurrency: JOBS_PAGES },
  );
  return pages.flatMap((page) => page.jobs);
});

const loadTrialRefs = Effect.fn('loadTrialRefs')(function* (runNumber: number) {
  const github = yield* EvalsGitHub;
  const refs = yield* github.json(
    'git/matching-refs/evals/',
    Schema.Array(GitRef),
    { seconds: 15 },
  );
  const shas = new Map<string, string>();
  let evalId: string | undefined;
  for (const { ref, object } of refs) {
    const parts = ref.split('/');
    const [, , runId = '', task, config, repeat] = parts;
    if (parts.length !== 6 || !runId.endsWith(`-${runNumber}`)) continue;
    evalId = runId;
    shas.set(`${task}/${config}/${repeat}`, object.sha);
  }
  return { evalId, shas };
});

const readStoredResult = Effect.fn('readStoredResult')(function* (sha: string) {
  const github = yield* EvalsGitHub;
  const text = yield* github.file(sha, '.eval/result.json');
  return yield* Schema.decodeUnknownEffect(StoredResult)(text);
});

const readArtifactResults = Effect.fn('readArtifactResults')(function* (
  id: number,
  wanted: ReadonlySet<string>,
) {
  const github = yield* EvalsGitHub;
  const { artifacts } = yield* github.json(
    `actions/runs/${id}/artifacts?per_page=100`,
    Artifacts,
    { seconds: 10 },
  );
  const results = yield* Effect.forEach(
    artifacts.filter(
      (artifact) => !artifact.expired && wanted.has(artifact.name),
    ),
    (artifact) =>
      github.bytes(`actions/artifacts/${artifact.id}/zip`).pipe(
        Effect.map((zip) => {
          const files = unzipSync(zip, {
            filter: (file) => file.name === 'result.json',
          });
          const result = files['result.json'];
          return result === undefined ? [] : [strFromU8(result)];
        }),
      ),
    { concurrency: CONCURRENCY },
  );
  return yield* Effect.forEach(
    results.flat(),
    (text) => Schema.decodeUnknownEffect(StoredResult)(text),
    { concurrency: 'unbounded' },
  );
});

function parseJobName(
  name: string,
): { task: string; config: string; repeat: number } | undefined {
  const parts = name.split(' · ');
  if (parts.length !== 3) return undefined;
  const [task = '', config = '', repeat = ''] = parts;
  const number = Number(repeat);
  return Number.isInteger(number)
    ? { task, config, repeat: number }
    : undefined;
}

export const loadEvalRun = Effect.fn('loadEvalRun')(function* (id: number) {
  const [summary, jobs] = yield* Effect.all([findEvalRun(id), loadJobs(id)], {
    concurrency: 2,
  });
  const { evalId, shas: refs } = yield* loadTrialRefs(summary.number);
  const planned = jobs.flatMap((job) => {
    const key = parseJobName(job.name);
    return key === undefined ? [] : [{ ...key, job }];
  });
  const stored = yield* Effect.forEach(
    planned.filter((trial) => refs.has(trialKeyOf(trial))),
    (trial) =>
      readStoredResult(refs.get(trialKeyOf(trial)) ?? '').pipe(
        Effect.map((result) => [trialKeyOf(trial), result] as const),
      ),
    { concurrency: CONCURRENCY },
  );
  const results = new Map<string, typeof TrialResult.Type>(stored);
  const waiting = planned.filter(
    (trial) =>
      !results.has(trialKeyOf(trial)) && trial.job.status === 'completed',
  );
  const fromArtifacts = yield* readArtifactResults(
    id,
    new Set(
      waiting.map(
        (trial) => `eval-${trial.task}-${trial.config}-${trial.repeat}`,
      ),
    ),
  );
  for (const result of fromArtifacts) results.set(trialKeyOf(result), result);
  const trials = planned.map((trial): EvalTrial => ({
    task: trial.task,
    config: trial.config,
    repeat: trial.repeat,
    phase: phaseOfJob(trial.job),
    result: results.get(trialKeyOf(trial)) ?? null,
    sha: refs.get(trialKeyOf(trial)) ?? null,
    jobUrl: trial.job.html_url,
  }));
  return {
    ...summary,
    evalId: evalId ?? summary.evalId,
    trials,
  } satisfies EvalRun;
});
