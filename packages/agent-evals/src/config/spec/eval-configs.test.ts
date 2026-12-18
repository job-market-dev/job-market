import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Layer, Schema } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import { settingsFixture } from '../../spec/fixtures.test-utils.ts';
import { ConfigNameTaken } from '../errors.ts';
import { EvalConfigs } from '../eval-configs.ts';
import { EvalConfigSettings } from '../schemas.ts';

const withConfigs = <A, E>(body: Effect.Effect<A, E, EvalConfigs>) =>
  runInRolledBackTransaction(
    body.pipe(
      Effect.provide(Layer.fresh(EvalConfigs.layerWithoutDependencies)),
    ),
  );

describe('EvalConfigs', () => {
  test('the seed holds current, no-agents-md and bare', () =>
    withConfigs(
      Effect.gen(function* () {
        const configs = yield* EvalConfigs;
        const names = new Set(
          (yield* configs.list()).map((config) => config.name),
        );
        for (const name of ['bare', 'current', 'no-agents-md'])
          assert.ok(names.has(name));
        const current = yield* configs.get('current');
        assert.equal(current?.settings.agents_md_root, 'main');
        assert.ok(current.settings.prompt.includes('{{instruction}}'));
      }),
    ));

  test('create refuses a taken name, update changes and archive hides', () =>
    withConfigs(
      Effect.gen(function* () {
        const configs = yield* EvalConfigs;
        const input = {
          name: 'test-copy',
          description: 'копия',
          basedOn: 'current',
          settings: settingsFixture,
        };
        yield* configs.create(input);
        const taken = yield* configs.create(input).pipe(Effect.flip);
        assert.ok(taken instanceof ConfigNameTaken);
        assert.equal(
          yield* configs.update({
            ...input,
            settings: { ...settingsFixture, effort: 'high' },
          }),
          true,
        );
        assert.equal(
          (yield* configs.get('test-copy'))?.settings.effort,
          'high',
        );
        yield* configs.archive('test-copy');
        const listed = new Set(
          (yield* configs.list()).map((config) => config.name),
        );
        assert.ok(!listed.has('test-copy'));
        assert.equal(
          yield* configs.update({ ...input, name: 'missing' }),
          false,
        );
      }),
    ));
});

describe('EvalConfigSettings', () => {
  const decode = Schema.decodeUnknownSync(EvalConfigSettings);

  test('a prompt without placeholders is refused', () => {
    assert.throws(
      () => decode({ ...settingsFixture, prompt: 'просто текст' }),
      /\{\{issue\}\}/u,
    );
  });

  test('a file path outside the repository is refused', () => {
    assert.throws(
      () =>
        decode({
          ...settingsFixture,
          files: [{ path: '../secrets', content: 'x' }],
        }),
      /\.\./u,
    );
  });
});
