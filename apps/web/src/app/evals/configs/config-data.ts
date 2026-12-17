import { AgentEvals } from '@job-market/agent-evals';
import { Effect } from 'effect';

import { runEffect } from '../../../runtime.ts';
import { evalsRuntime } from '../evals-runtime.ts';
import { loadConfigParams } from './config-url.ts';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const NO_LAYER_FILES: AgentEvals.LayerFiles = { agentsMd: [], skills: [] };

const layerFilesOrNone = Effect.fn('layerFilesOrNone')(function* () {
  const github = yield* AgentEvals.EvalGitHub;
  return yield* github.layerFiles().pipe(
    Effect.map((files) => ({ files, filesError: false })),
    Effect.catch((error) =>
      Effect.logWarning('Файлы main не прочитаны', error).pipe(
        Effect.as({ files: NO_LAYER_FILES, filesError: true }),
      ),
    ),
  );
});

const loadEditor = Effect.fn('loadEvalConfigEditor')(function* (
  name: string | null,
  compare: string | null,
) {
  const configs = yield* AgentEvals.EvalConfigs;
  const [all, layer] = yield* Effect.all([configs.list(), layerFilesOrNone()], {
    concurrency: 'unbounded',
  });
  const config =
    all.find((item) => item.name === name) ??
    (name === null ? undefined : yield* configs.get(name));
  const other = all.find((item) => item.name === compare);
  return {
    config: config ?? null,
    names: all.map((item) => item.name),
    layer: layer.files,
    filesError: layer.filesError,
    comparison:
      config === undefined || other === undefined
        ? null
        : {
            name: other.name,
            before: AgentEvals.settingsText(other.settings),
            after: AgentEvals.settingsText(config.settings),
          },
  };
});

export async function loadConfigPage(name: string, searchParams: SearchParams) {
  const query = await loadConfigParams(searchParams);
  return runEffect(evalsRuntime, loadEditor(name, query.compare), {
    module: 'evals',
    name: 'Eval config page',
    annotations: { config: name },
  });
}

export async function loadNewConfigPage(searchParams: SearchParams) {
  const query = await loadConfigParams(searchParams);
  return runEffect(evalsRuntime, loadEditor(query.from ?? 'current', null), {
    module: 'evals',
    name: 'New eval config page',
  });
}

export async function loadConfigList() {
  return runEffect(
    evalsRuntime,
    AgentEvals.EvalConfigs.use((configs) => configs.list()),
    { module: 'evals', name: 'Eval configs page' },
  );
}
