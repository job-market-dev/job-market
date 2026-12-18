import { AgentEvals } from '@job-market/agent-evals';
import { Layer } from 'effect';

import { runtimeFor } from '../../runtime.ts';

export const evalsRuntime = runtimeFor(
  Layer.mergeAll(
    AgentEvals.EvalConfigs.layer,
    AgentEvals.EvalRuns.layer,
    AgentEvals.EvalTrials.layer,
    AgentEvals.EvalGitHub.layer,
  ),
);
