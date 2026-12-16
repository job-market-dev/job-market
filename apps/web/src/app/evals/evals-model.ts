import { EVAL_CONFIG_SOURCES } from '@job-market/database/values';
import { Schema } from 'effect';

const Source = Schema.Literals(EVAL_CONFIG_SOURCES);

const TestSummary = Schema.NullOr(
  Schema.Struct({
    ok: Schema.Boolean,
    passed: Schema.Number,
    failed: Schema.Number,
    total: Schema.Number,
  }),
);

const JudgeAnswer = Schema.Struct({
  question: Schema.String,
  answer: Schema.String,
  reason: Schema.String,
  unsure: Schema.Boolean,
  votes: Schema.Array(
    Schema.Struct({ answer: Schema.String, reason: Schema.String }),
  ),
});

export const TrialResult = Schema.Struct({
  run_id: Schema.String,
  task: Schema.String,
  config: Schema.String,
  repeat: Schema.Number,
  issue: Schema.Number,
  title: Schema.String,
  base_sha: Schema.String,
  reference_sha: Schema.String,
  config_snapshot: Schema.Struct({
    name: Schema.String,
    description: Schema.String,
    model: Schema.String,
    effort: Schema.NullOr(Schema.String),
    agents_md_root: Source,
    agents_md_packages: Source,
    skills: Source,
    allowed_tools: Schema.Array(Schema.String),
    prompt: Schema.optional(Schema.String),
  }),
  model: Schema.NullOr(Schema.String),
  cli_version: Schema.NullOr(Schema.String),
  agent_status: Schema.String,
  agent_reason: Schema.NullOr(Schema.String),
  num_turns: Schema.NullOr(Schema.Number),
  cost_usd: Schema.NullOr(Schema.Number),
  duration_s: Schema.Number,
  hidden_tests: TestSummary,
  p2p: TestSummary,
  checks: Schema.NullOr(
    Schema.Struct({
      types: Schema.String,
      lint: Schema.String,
      effect_patterns_new: Schema.Number,
    }),
  ),
  answer_search_hits: Schema.Array(Schema.String),
  judge: Schema.NullOr(Schema.Array(JudgeAnswer)),
  verdict: Schema.Literals(['passed', 'failed', 'error']),
  flags: Schema.Array(Schema.String),
});

export type EvalResult = typeof TrialResult.Type;

export type EvalJudgeAnswer = typeof JudgeAnswer.Type;

export type Phase =
  | 'queued'
  | 'sandbox'
  | 'agent'
  | 'tests'
  | 'judge'
  | 'saving'
  | 'done';

export const PHASE_LABEL: Readonly<Record<Phase, string>> = {
  queued: 'в очереди',
  sandbox: 'песочница',
  agent: 'агент пишет код',
  tests: 'тесты и проверки',
  judge: 'судья',
  saving: 'сохраняется',
  done: 'готово',
};

export type RunStatus = 'running' | 'done' | 'cancelled' | 'failed';

export type EvalRunSummary = {
  readonly id: number;
  readonly number: number;
  readonly evalId: string;
  readonly status: RunStatus;
  readonly branch: string;
  readonly startedAt: string;
  readonly title: string;
  readonly url: string;
};

export type EvalTrial = {
  readonly task: string;
  readonly config: string;
  readonly repeat: number;
  readonly phase: Phase;
  readonly result: EvalResult | null;
  readonly sha: string | null;
  readonly jobUrl: string | null;
};

export type EvalRun = EvalRunSummary & {
  readonly trials: readonly EvalTrial[];
};

export type TrialKey = Pick<EvalTrial, 'task' | 'config' | 'repeat'>;

export function trialKeyOf(trial: TrialKey): string {
  return `${trial.task}/${trial.config}/${trial.repeat}`;
}

export function runStatusOf(
  status: string | null,
  conclusion: string | null,
): RunStatus {
  if (status !== 'completed') return 'running';
  if (conclusion === 'cancelled') return 'cancelled';
  return conclusion === 'success' ? 'done' : 'failed';
}

const STEP_PHASES: readonly (readonly [string, Phase])[] = [
  ['Verdict', 'saving'],
  ['Judge', 'judge'],
  ['Tests and checks', 'tests'],
  ['Agent', 'agent'],
];

type JobState = {
  readonly status: string;
  readonly steps?:
    | readonly { readonly name: string; readonly status: string }[]
    | undefined;
};

export function phaseOfJob(job: JobState): Phase {
  if (job.status === 'completed') return 'done';
  if (job.status !== 'in_progress') return 'queued';
  const started = new Set(
    (job.steps ?? [])
      .filter((step) => step.status !== 'queued' && step.status !== 'pending')
      .map((step) => step.name),
  );
  return STEP_PHASES.find(([step]) => started.has(step))?.[1] ?? 'sandbox';
}
