import { AgentEvals } from '@job-market/agent-evals/client';

import { comparisonOf } from '../../evals-format.ts';
import type { Comparison } from '../../evals-format.ts';
import type { TaskFilter } from './run-url.ts';

export type ConfigRow = AgentEvals.ConfigStats & {
  readonly description: string;
  readonly delta: number | null;
  readonly comparison: Comparison;
};

function gradedOf(row: AgentEvals.ConfigStats): number {
  return row.done - row.errors;
}

export function configRows(
  configs: readonly AgentEvals.ConfigSnapshot[],
  trials: readonly AgentEvals.TrialSummary[],
  baseline: string | null,
): readonly ConfigRow[] {
  const stats = configs.map((config) =>
    Object.assign(AgentEvals.configStats(config.name, trials), {
      description: config.description,
    }),
  );
  const base = stats.find((row) => row.config === baseline);
  return stats.map((row) => {
    if (base === undefined || row.config === base.config)
      return Object.assign(row, { delta: null, comparison: 'same' as const });
    return Object.assign(row, {
      delta:
        row.passRate === null || base.passRate === null
          ? null
          : row.passRate - base.passRate,
      comparison: comparisonOf(row.passRate, base.passRate, gradedOf(row)),
    });
  });
}

function passRateOf(trials: readonly AgentEvals.TrialSummary[]): number | null {
  const graded = trials.filter(
    (trial) => trial.verdict === 'passed' || trial.verdict === 'failed',
  );
  if (graded.length === 0) return null;
  return (
    graded.filter((trial) => trial.verdict === 'passed').length / graded.length
  );
}

export function visibleTasks(
  tasks: readonly string[],
  configs: readonly string[],
  trials: readonly AgentEvals.TrialSummary[],
  filter: TaskFilter,
): readonly string[] {
  if (filter === 'all') return tasks;
  return tasks.filter((task) => {
    const own = trials.filter((trial) => trial.task === task);
    if (filter === 'failed')
      return own.some((trial) => trial.verdict === 'failed');
    const rates = new Set(
      configs.map((config) =>
        passRateOf(own.filter((trial) => trial.config === config)),
      ),
    );
    return rates.size > 1;
  });
}

const COMPARISON_WORDS: Readonly<Record<Comparison, string>> = {
  better: 'лучше',
  worse: 'хуже',
  same: 'так же (разница не больше одной попытки)',
};

export function summarySentence(
  rows: readonly ConfigRow[],
  baseline: string | null,
): string {
  const [best] = rows
    .filter((row) => row.passRate !== null)
    .toSorted((a, b) => (b.passRate ?? 0) - (a.passRate ?? 0));
  if (best === undefined)
    return 'Итогов пока нет: ни одна попытка не дошла до оценки.';
  const comparisons = rows
    .filter((row) => row.config !== baseline && row.delta !== null)
    .map(
      (row) =>
        `${row.config} — ${COMPARISON_WORDS[row.comparison]}, чем ${baseline ?? ''}.`,
    );
  return [
    `Чаще всех зачтён ${best.config}: ${best.passed} из ${gradedOf(best)}.`,
    ...comparisons,
  ].join(' ');
}
