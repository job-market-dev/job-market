import type { EvalTrialStatus } from '@job-market/database/values';

import type {
  FileSnapshot,
  LogEntry,
  TrialOutputs,
  TrialResult,
  Verdict,
} from './schemas.ts';

export type TrialSummary = {
  readonly id: number;
  readonly runId: number;
  readonly task: string;
  readonly config: string;
  readonly repeat: number;
  readonly status: EvalTrialStatus;
  readonly verdict: Verdict | null;
  readonly result: TrialResult | null;
  readonly jobUrl: string | null;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
};

export type TrialDetail = TrialSummary & {
  readonly files: readonly FileSnapshot[];
  readonly log: readonly LogEntry[];
  readonly outputs: TrialOutputs | null;
};

export type Condition = {
  readonly label: string;
  readonly ok: boolean | null;
  readonly detail: string;
};

export type ConfigStats = {
  readonly config: string;
  readonly total: number;
  readonly done: number;
  readonly passed: number;
  readonly errors: number;
  readonly passRate: number | null;
  readonly quality: number | null;
  readonly costUsd: number | null;
  readonly durationS: number | null;
};

export type TrialKey = Pick<TrialSummary, 'task' | 'config' | 'repeat'>;

export type TrialCount = {
  readonly runId: number;
  readonly config: string;
  readonly status: EvalTrialStatus;
  readonly verdict: Verdict | null;
  readonly count: number;
};
