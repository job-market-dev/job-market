import type { EvalRun, EvalRunTask } from '@job-market/database';
import { Effect, Schema } from 'effect';

import { ConfigSnapshot } from '../../config/schemas.ts';
import { FileSnapshot } from '../../trial/schemas.ts';
import type { RunSummary, RunTask } from '../types.ts';

const decodeConfigs = Schema.decodeUnknownEffect(Schema.Array(ConfigSnapshot));
const decodeFiles = Schema.decodeUnknownEffect(Schema.Array(FileSnapshot));

export const runSummaryOf = Effect.fn('runSummaryOf')(function* (row: EvalRun) {
  const summary: RunSummary = {
    id: row.id,
    goal: row.goal,
    status: row.status,
    tasks: row.tasks,
    repeats: row.repeats,
    configs: yield* decodeConfigs(row.configs),
    baselineConfig: row.baselineConfig,
    githubRunUrl: row.githubRunUrl,
    error: row.error,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
  return summary;
});

export const runTaskOf = Effect.fn('runTaskOf')(function* (row: EvalRunTask) {
  const task: RunTask = {
    task: row.task,
    issue: row.issue,
    title: row.title,
    instruction: row.instruction,
    base_sha: row.baseSha,
    reference_sha: row.referenceSha,
    reference_files: yield* decodeFiles(row.referenceFiles),
  };
  return task;
});
