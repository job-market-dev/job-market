import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { AgentEvals } from '@job-market/agent-evals';
import { Effect, Layer, Schema } from 'effect';

const Matrix = Schema.Array(
  Schema.Struct({
    task: Schema.String,
    config: Schema.String,
    repeat: Schema.Int,
  }),
);

const services = Layer.mergeAll(
  AgentEvals.EvalRuns.layer,
  AgentEvals.EvalTrials.layer,
);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    run: { type: 'string' },
    out: { type: 'string' },
    plan: { type: 'string' },
    record: { type: 'string' },
    task: { type: 'string' },
    config: { type: 'string' },
    repeat: { type: 'string' },
    'github-run-url': { type: 'string' },
    'job-url': { type: 'string' },
    error: { type: 'string' },
  },
});

function required(name: string, value: string | undefined): string {
  if (value === undefined || value === '')
    throw new Error(`evals-ci ${positionals[0] ?? ''}: нужен --${name}`);
  return value;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

const runId = Number(required('run', values.run));
if (!Number.isInteger(runId) || runId < 1)
  throw new Error(`--run должен быть номером прогона, а не «${values.run}»`);

const startRun = Effect.fn('evalsCi.startRun')(function* () {
  const runs = yield* AgentEvals.EvalRuns;
  const plan = yield* runs.start(runId, values['github-run-url'] ?? null);
  if (plan === null) throw new Error(`Прогона #${runId} нет в базе`);
  writeFileSync(required('out', values.out), JSON.stringify(plan, null, 2));
  return `прогон #${runId}: ${plan.tasks.length} задач × ${plan.configs.length} конфигов × ${plan.repeats}`;
});

const savePlan = Effect.fn('evalsCi.savePlan')(function* () {
  const dir = required('plan', values.plan);
  const runs = yield* AgentEvals.EvalRuns;
  const trials = yield* AgentEvals.EvalTrials;
  const tasks = yield* Schema.decodeUnknownEffect(
    Schema.Array(AgentEvals.PlannedTask),
  )(readJson(join(dir, 'tasks.json')));
  const matrix = yield* Schema.decodeUnknownEffect(Matrix)(
    readJson(join(dir, 'expected.json')),
  );
  yield* runs.addTasks(runId, tasks);
  yield* trials.queue(runId, matrix);
  return `прогон #${runId}: записано задач ${tasks.length}, попыток в очереди ${matrix.length}`;
});

const trialStarted = Effect.fn('evalsCi.trialStarted')(function* () {
  const trials = yield* AgentEvals.EvalTrials;
  const key = {
    task: required('task', values.task),
    config: required('config', values.config),
    repeat: Number(required('repeat', values.repeat)),
  };
  yield* trials.start(runId, key, values['job-url'] ?? null);
  return `попытка ${key.task} × ${key.config} × ${key.repeat} начата`;
});

const saveTrial = Effect.fn('evalsCi.saveTrial')(function* () {
  const trials = yield* AgentEvals.EvalTrials;
  const record = yield* Schema.decodeUnknownEffect(AgentEvals.TrialRecord)(
    readJson(required('record', values.record)),
  );
  yield* trials.record(runId, record, values['job-url'] ?? null);
  const { result } = record;
  return `попытка ${result.task} × ${result.config} × ${result.repeat}: ${result.verdict}`;
});

const finishRun = Effect.fn('evalsCi.finishRun')(function* () {
  const runs = yield* AgentEvals.EvalRuns;
  const trials = yield* AgentEvals.EvalTrials;
  const closed = yield* trials.closeUnfinished(runId);
  yield* runs.finish(runId, values.error ?? null);
  return `прогон #${runId} закончен; не дошли до конца: ${closed}`;
});

const commands = {
  'start-run': startRun,
  'save-plan': savePlan,
  'trial-started': trialStarted,
  'save-trial': saveTrial,
  'finish-run': finishRun,
};

const command = positionals[0];
const program = Object.entries(commands).find(
  ([name]) => name === command,
)?.[1];
if (program === undefined)
  throw new Error(
    `evals-ci: команда — одна из ${Object.keys(commands).join(', ')}`,
  );

const message = await Effect.runPromise(
  program().pipe(Effect.provide(services)),
);
console.log(message);
process.exit(0);
