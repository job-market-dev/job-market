import { Effect, Schema, SchemaGetter, SchemaTransformation } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { BoardFetchError } from './board-job.ts';
import type { Board } from './board-job.ts';

const REQUEST_TIMEOUT = '30 seconds';

export function boardUrlSlug(
  boardUrl: string,
  hosts: ReadonlySet<string>,
): string | undefined {
  const url = URL.parse(boardUrl);
  if (url === null || !hosts.has(url.hostname)) return undefined;
  const segments = url.pathname.split('/').filter((part) => part !== '');
  return segments.length === 1 ? segments[0] : undefined;
}

export function providerRawJob<Job, Row extends Schema.Constraint>(
  job: Schema.Decoder<Job>,
  row: Row,
  toRow: (job: Job, raw: Readonly<Record<string, unknown>>) => Row['Encoded'],
) {
  return Schema.Record(Schema.String, Schema.Unknown).pipe(
    Schema.decodeTo(
      row,
      new SchemaTransformation.Transformation(
        SchemaGetter.transformEffect((raw, options) =>
          Schema.decodeUnknownEffect(job)(raw, options).pipe(
            Effect.map((decoded) => toRow(decoded, raw)),
            Effect.mapError((error) => error.issue),
          ),
        ),
        SchemaGetter.forbidden(() => 'a raw_jobs row is not encoded back'),
      ),
    ),
  );
}

export const fetchBoardResponse = Effect.fn('fetchBoardResponse')(function* <A>(
  board: Board,
  requestUrl: string,
  urlParams: Readonly<Record<string, string>>,
  response: Schema.Decoder<A>,
) {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.transform((sendRequest) =>
      Effect.provideService(sendRequest, FetchHttpClient.RequestInit, {
        redirect: 'manual',
      }),
    ),
    HttpClient.filterStatusOk,
  );

  return yield* client.get(requestUrl, { urlParams }).pipe(
    Effect.flatMap((httpResponse) => httpResponse.json),
    Effect.flatMap(Schema.decodeUnknownEffect(response)),
    Effect.timeout(REQUEST_TIMEOUT),
    Effect.mapError(
      (cause) =>
        new BoardFetchError({
          provider: board.provider,
          url: board.url,
          cause,
        }),
    ),
  );
});
