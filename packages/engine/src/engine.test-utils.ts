import assert from 'node:assert/strict';

import { Connectors } from '@job-market/connectors';
import type {
  Connector,
  ConnectorId,
  DrainError,
  DrainOptions,
  DrainResult,
  DrainSource,
  MineError,
  MinePublication,
  MineResult,
} from '@job-market/connectors';
import { Db } from '@job-market/db';
import { EffectDrizzleQueryError } from 'drizzle-orm/effect-core';
import { Cause, Effect, Exit, Layer, Option, Result } from 'effect';
import { TestClock } from 'effect/testing';

import { EnqueueError } from './errors/index.ts';
import { DrainSourceQueue, MineQueue } from './queues.ts';
import type { DrainSourceJob, JobQueue, MineJob } from './queues.ts';

export type MemoryJobQueue<Job> = {
  readonly queue: JobQueue<Job>;
  readonly jobs: readonly Job[];
  readonly batches: readonly number[];
};

export function memoryJobQueue<Job>(
  options: { readonly failOnBatch?: number } = {},
): MemoryJobQueue<Job> {
  const jobs: Job[] = [];
  const batches: number[] = [];
  const queue: JobQueue<Job> = {
    enqueue: (batch) =>
      Effect.suspend(() => {
        batches.push(batch.length);
        if (batches.length === options.failOnBatch) {
          return Effect.fail(
            new EnqueueError({
              queue: 'memory',
              cause: new Error(
                `Memory queue failed on batch ${String(batches.length)}`,
              ),
            }),
          );
        }
        jobs.push(...batch);
        return Effect.void;
      }),
  };
  return { queue, jobs, batches };
}

export function queryError(query: string): EffectDrizzleQueryError {
  return new EffectDrizzleQueryError({
    query,
    params: [],
    cause: new Error('connection reset'),
  });
}

type FakeConnectorParts = {
  readonly drain?: (
    source: DrainSource,
    options: DrainOptions,
  ) => Effect.Effect<DrainResult, DrainError>;
  readonly mine?: (
    publication: MinePublication,
  ) => Effect.Effect<MineResult, MineError>;
};

type FakeConnector = {
  readonly connector: Connector;
  readonly drained: readonly DrainOptions[];
  readonly mined: readonly MinePublication[];
};

export function fakeConnector(
  id: ConnectorId,
  parts: FakeConnectorParts = {},
): FakeConnector {
  const drained: DrainOptions[] = [];
  const mined: MinePublication[] = [];
  const connector: Connector = {
    id,
    drain: (source, options) =>
      Effect.suspend(() => {
        drained.push(options);
        return parts.drain === undefined
          ? Effect.die(new Error(`drain of ${id} is not expected`))
          : parts.drain(source, options);
      }),
    mine: (publication) =>
      Effect.suspend(() => {
        mined.push(publication);
        return parts.mine === undefined
          ? Effect.die(new Error(`mine of ${id} is not expected`))
          : parts.mine(publication);
      }),
  };
  return { connector, drained, mined };
}

type EngineSetup = {
  readonly now: Date;
  readonly connectors: readonly Connector[];
  readonly drainQueue?: MemoryJobQueue<DrainSourceJob>;
  readonly mineQueue?: MemoryJobQueue<MineJob>;
};

type EngineServices = Connectors | Db | DrainSourceQueue | MineQueue;

export async function runWithTestEngine<A, E>(
  effect: Effect.Effect<A, E, EngineServices>,
  setup: EngineSetup,
): Promise<Exit.Exit<A, E | Layer.Error<typeof Db.layer>>> {
  const layer = Layer.mergeAll(
    Layer.succeed(
      Connectors,
      Connectors.of({
        get: (id) =>
          Option.fromNullishOr(
            setup.connectors.find((connector) => connector.id === id),
          ),
        ids: setup.connectors.map((connector) => connector.id),
      }),
    ),
    Layer.succeed(
      DrainSourceQueue,
      (setup.drainQueue ?? memoryJobQueue<DrainSourceJob>()).queue,
    ),
    Layer.succeed(
      MineQueue,
      (setup.mineQueue ?? memoryJobQueue<MineJob>()).queue,
    ),
    TestClock.layer(),
  );
  return Effect.runPromiseExit(
    Effect.gen(function* () {
      yield* TestClock.setTime(setup.now.getTime());
      return yield* effect;
    }).pipe(Effect.provide(layer), Effect.provide(Db.layer)),
  );
}

export async function runDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

export async function succeeded<A, E>(
  exit: Promise<Exit.Exit<A, E>>,
): Promise<A> {
  const done = await exit;
  assert.ok(Exit.isSuccess(done), String(done));
  return done.value;
}

export async function failed<A, E>(exit: Promise<Exit.Exit<A, E>>): Promise<E> {
  const done = await exit;
  assert.ok(Exit.isFailure(done), 'the effect succeeded');
  const error = Cause.findError(done.cause);
  assert.ok(Result.isSuccess(error), String(done));
  return error.success;
}
