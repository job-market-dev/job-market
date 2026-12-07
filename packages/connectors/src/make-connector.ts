import type { ClassificationError } from '@job-market/classifier';
import type { Db } from '@job-market/db';
import type { ExtractionError } from '@job-market/extractor';
import type { PublicationForModel } from '@job-market/publication-text';
import { Context, Effect, Result } from 'effect';

import type {
  Connector,
  ConnectorId,
  DrainResult,
  DrainSource,
  ProcessOutcome,
  SourceRead,
} from './contract.ts';
import { decodeSource } from './decode-source.ts';
import type { DecodedSource, SourceSchemas } from './decode-source.ts';
import { saveMineOutcome } from './save-mine-outcome.ts';
import { savePublications } from './save-publications.ts';

type ReadSource<Config, Cursor, R> = (
  source: DecodedSource<Config, Cursor>,
  deadline: number,
) => Effect.Effect<SourceRead, Error, R>;

type ProcessPublication<R> = (
  publication: PublicationForModel,
) => Effect.Effect<ProcessOutcome, ClassificationError | ExtractionError, R>;

const drainWith = Effect.fn('drainWith')(function* <Config, Cursor, R>(
  connector: ConnectorId,
  schemas: SourceSchemas<Config, Cursor>,
  read: ReadSource<Config, Cursor, R>,
  source: DrainSource,
  deadline: number,
) {
  const result = yield* decodeSource(schemas, source).pipe(
    Effect.flatMap((decoded) => read(decoded, deadline)),
    Effect.result,
  );
  if (Result.isFailure(result)) {
    return {
      status: 'failed',
      inserted: 0,
      pendingIds: [],
      cursor: source.cursor,
      error: result.failure,
    } satisfies DrainResult;
  }
  const { publications, cursor, more = false, error } = result.success;
  const pendingIds = yield* savePublications({
    connector,
    sourceId: source.id,
    cursor,
    publications,
  });
  const written = { inserted: pendingIds.length, pendingIds, cursor };
  if (error !== undefined) {
    return { status: 'failed', ...written, error } satisfies DrainResult;
  }
  return { status: more ? 'more' : 'done', ...written } satisfies DrainResult;
});

export const makeConnector = Effect.fn('makeConnector')(function* <
  Config,
  Cursor,
  ReadServices,
  ProcessServices,
>(
  id: ConnectorId,
  schemas: SourceSchemas<Config, Cursor>,
  read: ReadSource<Config, Cursor, ReadServices>,
  process: ProcessPublication<ProcessServices>,
) {
  const services = yield* Effect.context<ReadServices | ProcessServices | Db>();
  const withServices = <A, E>(
    effect: Effect.Effect<A, E, ReadServices | ProcessServices | Db>,
  ): Effect.Effect<A, E> =>
    Effect.updateContext(effect, (caller: Context.Context<never>) =>
      Context.merge(services, caller),
    );
  return {
    id,
    drain: (source, { deadline }) =>
      withServices(drainWith(id, schemas, read, source, deadline)),
    mine: (publication) =>
      withServices(
        process(publication).pipe(
          Effect.flatMap((outcome) => saveMineOutcome(publication.id, outcome)),
        ),
      ),
  } satisfies Connector;
});
