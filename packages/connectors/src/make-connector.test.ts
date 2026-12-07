import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, References, Schema } from 'effect';

import { testDbLayer } from './fixtures.test-utils.ts';
import { makeConnector } from './make-connector.ts';

const annotationsInRead = Effect.fn('annotationsInRead')(function* () {
  const annotations = yield* References.CurrentLogAnnotations;
  return yield* Effect.fail(new Error(JSON.stringify(annotations)));
});

describe('makeConnector', () => {
  test('drain sees the log annotations of its caller, not of the place where the connector was built', async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const connector = yield* makeConnector(
          'greenhouse',
          { config: Schema.Struct({}), cursor: Schema.Null },
          annotationsInRead,
          () => Effect.die(new Error('mine is not called')),
        ).pipe(Effect.annotateLogs({ phase: 'build' }));
        return yield* connector
          .drain(
            { id: 'source-1', key: 'acme', config: {}, cursor: null },
            { deadline: Number.MAX_SAFE_INTEGER },
          )
          .pipe(Effect.annotateLogs({ phase: 'drain' }));
      }).pipe(Effect.provide(testDbLayer)),
    );

    assert.equal(result.status, 'failed');
    assert.deepEqual(JSON.parse(result.error.message), { phase: 'drain' });
  });
});
