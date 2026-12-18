import { AgentEvals } from '@job-market/agent-evals';
import { Effect } from 'effect';

import { runEffect } from '../../../../runtime.ts';
import { VERDICT_LABELS } from '../../evals-format.ts';
import { evalsRuntime } from '../../evals-runtime.ts';
import { filePairs, versionKey } from './diff-versions.ts';
import type { Version, VersionOption } from './diff-versions.ts';
import { loadTrialParams } from './trial-url.ts';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function versionOptions(
  siblings: readonly AgentEvals.TrialSummary[],
  issue: number,
): readonly VersionOption[] {
  return [
    { value: 'reference', label: `Эталон (смерженный PR задачи #${issue})` },
    { value: 'base', label: 'Исходный код (до задачи)' },
    ...siblings.map((sibling) => ({
      value: `trial-${sibling.id}`,
      label: `Попытка ${AgentEvals.trialLabel(sibling)}${
        sibling.verdict === null ? '' : ` · ${VERDICT_LABELS[sibling.verdict]}`
      }`,
    })),
  ];
}

const loadTrial = Effect.fn('loadEvalTrial')(function* (
  id: number,
  left: Version | null,
  right: Version | null,
) {
  const runs = yield* AgentEvals.EvalRuns;
  const trials = yield* AgentEvals.EvalTrials;
  const trial = yield* trials.get(id);
  if (trial === undefined) return null;
  const run = yield* runs.get(trial.runId);
  const task = yield* runs.task(trial.runId, trial.task);
  const siblings = (yield* trials.listByRun(trial.runId)).filter(
    (other) => other.task === trial.task,
  );
  const leftVersion: Version = left ?? { kind: 'reference' };
  const rightVersion: Version = right ?? { kind: 'trial', id };
  const otherIds = [leftVersion, rightVersion]
    .filter((version) => version.kind === 'trial' && version.id !== id)
    .map((version) => (version.kind === 'trial' ? version.id : id));
  const others = yield* Effect.forEach(otherIds, trials.get, {
    concurrency: 'unbounded',
  });
  const trialFiles = new Map<number, readonly AgentEvals.FileSnapshot[]>([
    [id, trial.files],
  ]);
  for (const other of others)
    if (other !== undefined && other.task === trial.task)
      trialFiles.set(other.id, other.files);
  const result = trial.result;
  const issue = task?.issue ?? result?.issue ?? 0;
  return {
    trial,
    result,
    run,
    task,
    issue,
    versions: versionOptions(siblings, issue),
    left: versionKey(leftVersion),
    right: versionKey(rightVersion),
    pairs: filePairs(
      { reference: task?.reference_files ?? [], trials: trialFiles },
      leftVersion,
      rightVersion,
    ),
    config:
      result?.config_snapshot ??
      run?.configs.find((item) => item.name === trial.config) ??
      null,
  };
});

export type TrialData = Exclude<
  Effect.Success<ReturnType<typeof loadTrial>>,
  null
>;

export async function loadTrialPage(id: number, searchParams: SearchParams) {
  const query = await loadTrialParams(searchParams);
  return runEffect(evalsRuntime, loadTrial(id, query.left, query.right), {
    module: 'evals',
    name: 'Eval trial page',
    annotations: { trialId: id },
  });
}
