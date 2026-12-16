import type { BoardProvider } from '@job-market/database/values';
import { Effect, Schema, SchemaGetter, SchemaTransformation } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { BoardFetchError } from './board-fetch-error.ts';

const REQUEST_TIMEOUT = '30 seconds';

export function boardSlug(
  boardUrl: string,
  hosts: ReadonlySet<string>,
): string | undefined {
  const url = URL.parse(boardUrl);
  if (url === null || !hosts.has(url.hostname)) return undefined;
  const segments = url.pathname.split('/').filter((part) => part !== '');
  return segments.length === 1 ? segments[0] : undefined;
}

export function providerVacancySchema<Job, Row>(
  job: Schema.Decoder<Job>,
  row: Schema.Codec<Row, Row>,
  toRow: (job: Job, raw: Readonly<Record<string, unknown>>) => Row,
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
        SchemaGetter.forbidden(
          () => 'a provider_vacancies row is not encoded back',
        ),
      ),
    ),
  );
}

export const fetchProviderJson = Effect.fn('fetchProviderJson')(function* <
  Response,
>(
  provider: BoardProvider,
  boardUrl: string,
  requestUrl: string,
  urlParams: Readonly<Record<string, string>>,
  response: Schema.Decoder<Response>,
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
    Effect.flatMap((body) => body.json),
    Effect.flatMap(Schema.decodeUnknownEffect(response)),
    Effect.timeout(REQUEST_TIMEOUT),
    Effect.mapError(
      (cause) => new BoardFetchError({ provider, url: boardUrl, cause }),
    ),
  );
});
