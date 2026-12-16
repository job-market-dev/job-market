import { Effect } from 'effect';

import { diffHtml } from '../../../../../evals-diff.ts';
import {
  trialKeyOf,
  type EvalResult,
  type EvalRun,
  type EvalTrial,
} from '../../../../../evals-model.ts';
import { loadEvalRun } from '../../../../../evals-runs.ts';
import {
  loadAgentDiff,
  loadDiffBetween,
  loadTrialLogs,
  referencePaths,
} from '../../../../../evals-trial.ts';
import type { DiffView } from './trial-tabs.tsx';

export type DiffAgainst = DiffView['against'];

export function trialHref(run: EvalRun, trial: EvalTrial): string {
  return `/evals/runs/${run.id}/${trialKeyOf(trial)}`;
}

const loadDiff = Effect.fn('loadTrialDiff')(function* (
  result: EvalResult,
  sha: string,
  against: DiffAgainst,
) {
  const agent = yield* loadAgentDiff(sha);
  if (against === 'base') return diffHtml(agent);
  const reference = yield* referencePaths(result);
  const patches = yield* loadDiffBetween(result.reference_sha, sha, [
    ...reference,
    ...agent.map((patch) => patch.path),
  ]);
  return diffHtml(patches);
});

const loadDetails = Effect.fn('loadTrialDetails')(function* (
  trial: EvalTrial,
  against: DiffAgainst,
) {
  if (trial.result === null || trial.sha === null)
    return { logs: null, html: null };
  return yield* Effect.all(
    {
      logs: loadTrialLogs(trial.sha),
      html: loadDiff(trial.result, trial.sha, against),
    },
    { concurrency: 2 },
  );
});

export const loadTrialPage = Effect.fn('loadTrialPage')(function* (
  id: number,
  key: string,
  against: DiffAgainst,
) {
  const run = yield* loadEvalRun(id);
  const trial = run.trials.find((item) => trialKeyOf(item) === key);
  if (trial === undefined) return null;
  const { logs, html } = yield* loadDetails(trial, against);
  const href = trialHref(run, trial);
  const diff: DiffView | null =
    html === null
      ? null
      : {
          against,
          html,
          baseHref: `${href}?against=base`,
          referenceHref: href,
        };
  return { run, trial, logs, diff };
});
