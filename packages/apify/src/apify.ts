import { ApifyApiError, ApifyClient } from 'apify-client';
import { Config, Context, Effect, Layer, Redacted } from 'effect';

import { ActorRunError } from './errors/actor-run-error.ts';
import { ApifyRequestError } from './errors/apify-request-error.ts';

export type ActorRun = {
  readonly runId: string;
  readonly items: readonly unknown[];
};

type ActorInput = Readonly<Record<string, unknown>>;

type ApifyOptions = {
  readonly token: string;
  readonly baseUrl?: string;
  readonly maxRetries?: number;
};

const UNFINISHED = new Set(['READY', 'RUNNING']);

const OUT_OF_CREDITS_STATUS = 402;

export function isOutOfCredits(error: unknown): boolean {
  return (
    error instanceof ApifyRequestError &&
    error.statusCode === OUT_OF_CREDITS_STATUS
  );
}

function statusCodeOf(cause: unknown): number | undefined {
  return cause instanceof ApifyApiError ? cause.statusCode : undefined;
}

export class Apify extends Context.Service<
  Apify,
  {
    readonly runActor: (
      actorId: string,
      input: ActorInput,
      options: { readonly waitSecs: number },
    ) => Effect.Effect<ActorRun, ApifyRequestError | ActorRunError>;
    readonly startActor: (
      actorId: string,
      input: ActorInput,
    ) => Effect.Effect<string, ApifyRequestError>;
    readonly collectRun: (
      runId: string,
      waitSecs: number,
    ) => Effect.Effect<ActorRun | 'running', ApifyRequestError | ActorRunError>;
  }
>()('@job-market/apify/Apify') {
  static make(options: ApifyOptions): Apify['Service'] {
    const client = new ApifyClient({
      token: options.token,
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
      ...(options.maxRetries === undefined
        ? {}
        : { maxRetries: options.maxRetries }),
    });

    const startActor = Effect.fn('Apify.startActor')(function* (
      actorId: string,
      input: ActorInput,
    ) {
      const run = yield* Effect.tryPromise({
        try: async () => client.actor(actorId).start(input),
        catch: (cause) =>
          new ApifyRequestError({
            actorId,
            statusCode: statusCodeOf(cause),
            cause,
          }),
      });
      return run.id;
    });

    const readDataset = (datasetId: string, runId: string) =>
      Effect.tryPromise({
        try: async () => {
          const collected: unknown[] = [];
          for await (const item of client.dataset(datasetId).listItems())
            collected.push(item);
          return collected;
        },
        catch: (cause) =>
          new ApifyRequestError({
            runId,
            statusCode: statusCodeOf(cause),
            cause,
          }),
      });

    const collectRun = Effect.fn('Apify.collectRun')(function* (
      runId: string,
      waitSecs: number,
    ): Effect.fn.Return<
      ActorRun | 'running',
      ApifyRequestError | ActorRunError
    > {
      const run = yield* Effect.tryPromise({
        try: async () => client.run(runId).waitForFinish({ waitSecs }),
        catch: (cause) =>
          new ApifyRequestError({
            runId,
            statusCode: statusCodeOf(cause),
            cause,
          }),
      });
      if (UNFINISHED.has(run.status)) return 'running';
      if (run.status !== 'SUCCEEDED') {
        return yield* new ActorRunError({ runId: run.id, status: run.status });
      }
      const items = yield* readDataset(run.defaultDatasetId, run.id);
      return { runId: run.id, items };
    });

    const runActor = Effect.fn('Apify.runActor')(function* (
      actorId: string,
      input: ActorInput,
      runOptions: { readonly waitSecs: number },
    ) {
      const runId = yield* startActor(actorId, input);
      const run = yield* collectRun(runId, runOptions.waitSecs);
      if (run === 'running') {
        return yield* new ActorRunError({ runId, status: 'RUNNING' });
      }
      return run;
    });

    return Apify.of({ runActor, startActor, collectRun });
  }

  static readonly layer = Layer.effect(
    this,
    Effect.map(Config.Redacted('APIFY_TOKEN'), (token) =>
      Apify.make({ token: Redacted.value(token) }),
    ),
  );
}
