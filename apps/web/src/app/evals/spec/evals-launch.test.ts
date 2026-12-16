import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { TRIAL_LIMIT } from '@job-market/evals/config-rules';
import { Effect, Layer, Predicate, Schema } from 'effect';

import { EvalConfigs, type EvalConfig } from '../evals-configs.ts';
import { EvalsGitHub } from '../evals-github.ts';
import { type EvalLaunch, launchEvalRun } from '../evals-launch.ts';
import { EVALS_WORKFLOW } from '../evals-links.ts';

type Post = {
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
};

type Fakes = {
  readonly active?: Readonly<Record<string, number>>;
  readonly configs?: readonly EvalConfig[];
};

function configOf(name: string): EvalConfig {
  return {
    name,
    description: `Конфиг ${name}`,
    model: 'opus',
    effort: null,
    agentsMdRoot: 'main',
    agentsMdPackages: 'main',
    skills: 'main',
    allowedTools: ['Read', 'Edit'],
    prompt: '{{issue}}\n{{instruction}}',
    basedOn: null,
    createdAt: new Date(0),
  };
}

const BASELINE = configOf('baseline');
const NO_SKILLS = configOf('no-skills');

function activeOf(path: string, active: Readonly<Record<string, number>>) {
  const status = new URL(path, 'https://github.test/').searchParams.get(
    'status',
  );
  return { total_count: status === null ? 0 : (active[status] ?? 0) };
}

function launchWith(launch: EvalLaunch, fakes: Fakes = {}) {
  const posts: Post[] = [];
  const github = Layer.succeed(
    EvalsGitHub,
    EvalsGitHub.of({
      json: <A>(path: string, schema: Schema.Decoder<A>) =>
        Schema.decodeUnknownEffect(schema)(activeOf(path, fakes.active ?? {})),
      file: () => Effect.die('file is not expected'),
      fileIfExists: () => Effect.die('fileIfExists is not expected'),
      bytes: () => Effect.die('bytes is not expected'),
      post: (path, body) =>
        Effect.sync(() => {
          posts.push({ path, body });
        }),
    }),
  );
  const configs = fakes.configs ?? [BASELINE, NO_SKILLS];
  const evalConfigs = Layer.succeed(
    EvalConfigs,
    EvalConfigs.of({
      list: () => Effect.succeed([...configs]),
      byName: (name) =>
        Effect.succeed(configs.find((config) => config.name === name)),
      byNames: (names) =>
        Effect.succeed(configs.filter((config) => names.includes(config.name))),
      insert: () => Effect.die('insert is not expected'),
    }),
  );
  return {
    launched: launchEvalRun(launch).pipe(
      Effect.provide(Layer.mergeAll(github, evalConfigs)),
    ),
    posts,
  };
}

const Dispatch = Schema.Struct({
  ref: Schema.String,
  inputs: Schema.Struct({
    tasks: Schema.String,
    configs: Schema.String,
    repeats: Schema.String,
    configs_json: Schema.String,
  }),
});

function launchOf(repeats: number, configs = ['baseline']): EvalLaunch {
  return {
    tasks: ['task-a', 'task-b', 'task-c'],
    configs,
    repeats,
    branch: 'main',
  };
}

async function refusal(launch: EvalLaunch, fakes: Fakes = {}) {
  const { launched, posts } = launchWith(launch, fakes);
  const error = await Effect.runPromise(Effect.flip(launched));
  assert.equal(posts.length, 0);
  assert.ok(Predicate.isTagged(error, 'EvalLaunchRefused'));
  return error;
}

describe('launchEvalRun', () => {
  test('launches exactly the trial limit', async () => {
    const { launched, posts } = launchWith(launchOf(TRIAL_LIMIT / 3));
    await Effect.runPromise(launched);
    assert.equal(posts.length, 1);
  });

  test('refuses one trial over the limit', async () => {
    const error = await refusal({
      ...launchOf(1),
      tasks: Array.from({ length: TRIAL_LIMIT + 1 }, (_, i) => `task-${i}`),
    });
    assert.ok(error.reason.includes(String(TRIAL_LIMIT + 1)));
  });

  test('refuses an empty selection and repeats below one or fractional', async () => {
    await refusal({ ...launchOf(1), tasks: [] });
    await refusal(launchOf(1, []));
    await refusal(launchOf(0));
    await refusal(launchOf(1.5));
  });

  test('refuses while a run is in progress or queued', async () => {
    await refusal(launchOf(1), { active: { in_progress: 1 } });
    await refusal(launchOf(1), { active: { queued: 1 } });
  });

  test('refuses when a chosen config is missing in the database', async () => {
    await refusal(launchOf(1, ['baseline', 'gone']));
  });

  test('dispatches the workflow with the configs in full', async () => {
    const { launched, posts } = launchWith({
      tasks: ['task-a', 'task-b'],
      configs: ['baseline', 'no-skills'],
      repeats: 2,
      branch: 'feature',
    });
    await Effect.runPromise(launched);
    assert.equal(posts.length, 1);
    const [post] = posts;
    assert.ok(post);
    assert.equal(post.path, `${EVALS_WORKFLOW}/dispatches`);
    const dispatch = Schema.decodeUnknownSync(Dispatch)(post.body);
    assert.equal(dispatch.ref, 'feature');
    assert.equal(dispatch.inputs.tasks, 'task-a,task-b');
    assert.equal(dispatch.inputs.configs, 'baseline,no-skills');
    assert.equal(dispatch.inputs.repeats, '2');
    assert.deepEqual(JSON.parse(dispatch.inputs.configs_json), [
      {
        name: 'baseline',
        description: 'Конфиг baseline',
        model: 'opus',
        effort: null,
        agents_md_root: 'main',
        agents_md_packages: 'main',
        skills: 'main',
        allowed_tools: ['Read', 'Edit'],
        prompt: '{{issue}}\n{{instruction}}',
      },
      {
        name: 'no-skills',
        description: 'Конфиг no-skills',
        model: 'opus',
        effort: null,
        agents_md_root: 'main',
        agents_md_packages: 'main',
        skills: 'main',
        allowed_tools: ['Read', 'Edit'],
        prompt: '{{issue}}\n{{instruction}}',
      },
    ]);
  });
});
