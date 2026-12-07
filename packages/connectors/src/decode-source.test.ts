import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Exit, Option, Schema } from 'effect';
import { TestClock } from 'effect/testing';

import { decodeSource } from './decode-source.ts';
import type { DecodedSource } from './decode-source.ts';
import { InvalidSourceConfig } from './invalid-source-config.ts';

const NOW = new Date('2026-11-20T12:00:00.000Z');

const schemas = {
  config: Schema.Struct({ board: Schema.String }),
  cursor: Schema.Struct({ publishedAfter: Schema.String }),
};

type Decoded = DecodedSource<
  typeof schemas.config.Type,
  typeof schemas.cursor.Type
>;

function decode(
  config: unknown,
  cursor: unknown,
): Promise<Exit.Exit<Decoded, InvalidSourceConfig>> {
  return Effect.runPromiseExit(
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW.getTime());
      return yield* decodeSource(schemas, {
        id: 'source-id',
        key: 'acme',
        config,
        cursor,
      });
    }).pipe(Effect.provide(TestClock.layer())),
  );
}

describe('decodeSource', () => {
  test('decodes config and cursor and looks back seven days from now', async () => {
    const exit = await decode(
      { board: 'acme' },
      { publishedAfter: '2026-11-19T00:00:00.000Z' },
    );

    assert.ok(Exit.isSuccess(exit));
    assert.deepEqual(exit.value, {
      key: 'acme',
      config: { board: 'acme' },
      cursor: { publishedAfter: '2026-11-19T00:00:00.000Z' },
      since: new Date('2026-11-13T12:00:00.000Z'),
    });
  });

  test('treats a cursor of another shape as the first poll', async () => {
    for (const cursor of [null, {}, { page: 3 }]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- каждый случай — свой прогон
      const exit = await decode({ board: 'acme' }, cursor);

      assert.ok(Exit.isSuccess(exit));
      assert.equal(exit.value.cursor, null);
    }
  });

  test('fails with InvalidSourceConfig when config does not match the schema', async () => {
    const exit = await decode({ token: 'acme' }, null);

    assert.ok(Exit.isFailure(exit));
    const error = Option.getOrUndefined(Exit.findErrorOption(exit));
    assert.ok(error instanceof InvalidSourceConfig);
    assert.equal(error.sourceKey, 'acme');
  });
});
