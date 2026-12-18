import type { EvalRunStatus } from '@job-market/database/values';

import type { ConfigSnapshot } from '../config/schemas.ts';
import type { PlannedTask } from './schemas.ts';

export type RunSummary = {
  readonly id: number;
  readonly goal: string;
  readonly status: EvalRunStatus;
  readonly tasks: readonly string[];
  readonly repeats: number;
  readonly configs: readonly ConfigSnapshot[];
  readonly baselineConfig: string | null;
  readonly githubRunUrl: string | null;
  readonly error: string | null;
  readonly createdAt: Date;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
};

export type RunPlan = {
  readonly id: number;
  readonly tasks: readonly string[];
  readonly repeats: number;
  readonly configs: readonly ConfigSnapshot[];
};

export type RunTask = PlannedTask;
