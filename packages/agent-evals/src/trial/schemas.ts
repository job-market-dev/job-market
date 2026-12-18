import { EVAL_VERDICTS } from '@job-market/database/values';
import { Schema } from 'effect';

import { ConfigSnapshot } from '../config/schemas.ts';

export const Verdict = Schema.Literals(EVAL_VERDICTS);
export type Verdict = typeof Verdict.Type;

export const FileSnapshot = Schema.Struct({
  path: Schema.String,
  before: Schema.NullOr(Schema.String),
  after: Schema.NullOr(Schema.String),
  skipped: Schema.NullOr(Schema.Literals(['binary', 'large'])),
});
export type FileSnapshot = typeof FileSnapshot.Type;

export const TestSummary = Schema.Struct({
  ok: Schema.Boolean,
  passed: Schema.Number,
  failed: Schema.Number,
  total: Schema.Number,
});
export type TestSummary = typeof TestSummary.Type;

const CheckStatus = Schema.Literals(['ok', 'fail', 'missing']);

const Checks = Schema.Struct({
  types: CheckStatus,
  lint: CheckStatus,
  effect_patterns_new: Schema.Number,
  effect_patterns_new_findings: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      rule: Schema.String,
      line: Schema.Number,
    }),
  ),
});

export const JudgeAnswer = Schema.Struct({
  question: Schema.String,
  answer: Schema.String,
  reason: Schema.String,
  unsure: Schema.Boolean,
  votes: Schema.Array(
    Schema.Struct({ answer: Schema.String, reason: Schema.String }),
  ),
});
export type JudgeAnswer = typeof JudgeAnswer.Type;

const AgentStatus = Schema.Literals(['done', 'blocked', 'timeout', 'error']);

export const TrialResult = Schema.Struct({
  task: Schema.String,
  config: Schema.String,
  repeat: Schema.Int,
  issue: Schema.Int,
  title: Schema.String,
  base_sha: Schema.String,
  reference_sha: Schema.String,
  config_snapshot: ConfigSnapshot,
  model: Schema.NullOr(Schema.String),
  cli_version: Schema.NullOr(Schema.String),
  agent_status: AgentStatus,
  agent_reason: Schema.NullOr(Schema.String),
  num_turns: Schema.NullOr(Schema.Number),
  cost_usd: Schema.NullOr(Schema.Number),
  duration_s: Schema.Number,
  hidden_tests: Schema.NullOr(TestSummary),
  p2p: Schema.NullOr(TestSummary),
  checks: Schema.NullOr(Checks),
  layer_conflicts: Schema.Array(Schema.String),
  answer_search_hits: Schema.Array(Schema.String),
  judge: Schema.NullOr(Schema.Array(JudgeAnswer)),
  verdict: Verdict,
  flags: Schema.Array(Schema.String),
});
export type TrialResult = typeof TrialResult.Type;

export const LogEntry = Schema.Struct({
  kind: Schema.Literals(['init', 'text', 'tool', 'tool_result', 'result']),
  title: Schema.String,
  text: Schema.String,
});
export type LogEntry = typeof LogEntry.Type;

export const TrialOutputs = Schema.Struct({
  prompt: Schema.String,
  tests: Schema.String,
  checks: Schema.String,
});
export type TrialOutputs = typeof TrialOutputs.Type;

export const TrialRecord = Schema.Struct({
  result: TrialResult,
  files: Schema.Array(FileSnapshot),
  log: Schema.Array(LogEntry),
  outputs: TrialOutputs,
});
export type TrialRecord = typeof TrialRecord.Type;
