import { Connectors } from '@job-market/connectors';
import type { MineError } from '@job-market/connectors';
import { Clock, Effect, Option, Result } from 'effect';

import {
  claimStaleBefore,
  mineJobKey,
  stateAfterMineError,
} from './mine-attempts.ts';
import {
  claimPublication,
  findOriginal,
  updatePublicationState,
} from './publications.ts';
import type { ClaimedPublication } from './publications.ts';
import { MineQueue } from './queues.ts';

export type MineJobInput = {
  readonly publicationId: string;
};

type MineJobResult = {
  readonly status:
    | 'vacancy'
    | 'not_vacancy'
    | 'duplicate'
    | 'retrying'
    | 'failed'
    | 'skipped';
  readonly vacancies: number;
};

const afterMineError = Effect.fn('afterMineError')(function* (
  publication: Pick<ClaimedPublication, 'id' | 'attempts'>,
  error: MineError,
) {
  const queue = yield* MineQueue;
  const now = new Date(yield* Clock.currentTimeMillis);
  const { id, attempts } = publication;
  const { state, retryDelaySeconds } = stateAfterMineError(
    attempts,
    error,
    now,
  );
  yield* updatePublicationState(id, state);
  if (retryDelaySeconds === undefined) {
    yield* Effect.logWarning('Publication mine failed', { err: error });
    return { status: 'failed', vacancies: 0 } satisfies MineJobResult;
  }
  yield* queue.enqueue([
    {
      publicationId: id,
      delaySeconds: retryDelaySeconds,
      idempotencyKey: mineJobKey(id, attempts),
    },
  ]);
  yield* Effect.logWarning('Publication mine retrying', {
    retryDelaySeconds,
    err: error,
  });
  return { status: 'retrying', vacancies: 0 } satisfies MineJobResult;
});

export const handleMineJob = Effect.fn('handleMineJob')(
  function* (input: MineJobInput) {
    const { publicationId } = input;
    const connectors = yield* Connectors;
    const now = new Date(yield* Clock.currentTimeMillis);

    const claimed = yield* claimPublication(publicationId, {
      now,
      staleBefore: claimStaleBefore(now),
      connectorIds: connectors.ids,
    });
    const connector = Option.flatMap(claimed, (publication) =>
      connectors.get(publication.connector),
    );
    if (Option.isNone(claimed) || Option.isNone(connector)) {
      yield* Effect.logInfo('Publication mine skipped', { publicationId });
      return { status: 'skipped', vacancies: 0 } satisfies MineJobResult;
    }
    const publication = claimed.value;
    const fields = {
      publicationId,
      connector: connector.value.id,
      attempts: publication.attempts,
    };

    const original = yield* findOriginal(publication.contentHash);
    if (Option.isSome(original)) {
      yield* updatePublicationState(publication.id, {
        status: 'duplicate',
        duplicateOfId: original.value,
        processedAt: now,
      });
      yield* Effect.logInfo('Publication is a copy', {
        ...fields,
        originalId: original.value,
      });
      return { status: 'duplicate', vacancies: 0 } satisfies MineJobResult;
    }

    const mined = yield* Effect.result(connector.value.mine(publication));
    if (Result.isFailure(mined)) {
      return yield* afterMineError(publication, mined.failure).pipe(
        Effect.annotateLogs(fields),
      );
    }
    yield* Effect.logInfo('Publication mined', { ...fields, ...mined.success });
    return mined.success satisfies MineJobResult;
  },
  Effect.annotateLogs({ module: 'engine' }),
);
