import type { EvalTrial } from '@job-market/database';
import { Effect, Schema } from 'effect';

import {
  FileSnapshot,
  LogEntry,
  TrialOutputs,
  TrialResult,
} from '../schemas.ts';
import type { TrialDetail, TrialSummary } from '../types.ts';

const decodeResult = Schema.decodeUnknownEffect(Schema.NullOr(TrialResult));
const decodeFiles = Schema.decodeUnknownEffect(Schema.Array(FileSnapshot));
const decodeLog = Schema.decodeUnknownEffect(Schema.Array(LogEntry));
const decodeOutputs = Schema.decodeUnknownEffect(Schema.NullOr(TrialOutputs));

export type TrialSummaryRow = Omit<EvalTrial, 'files' | 'log' | 'outputs'>;

export const trialSummaryOf = Effect.fn('trialSummaryOf')(function* (
  row: TrialSummaryRow,
) {
  const result = yield* decodeResult(row.result ?? null);
  const summary: TrialSummary = {
    id: row.id,
    runId: row.runId,
    task: row.task,
    config: row.config,
    repeat: row.repeat,
    status: row.status,
    verdict: row.verdict,
    result,
    jobUrl: row.jobUrl,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
  return summary;
});

export const trialDetailOf = Effect.fn('trialDetailOf')(function* (
  row: EvalTrial,
) {
  const summary = yield* trialSummaryOf(row);
  const detail: TrialDetail = {
    ...summary,
    files: yield* decodeFiles(row.files ?? []),
    log: yield* decodeLog(row.log ?? []),
    outputs: yield* decodeOutputs(row.outputs ?? null),
  };
  return detail;
});
