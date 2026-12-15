import type { BoardProvider } from '@job-market/database/values';
import { Effect, Schema, SchemaGetter, SchemaTransformation } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { BoardFetchError, BoardRawJob } from './board-job.ts';

const REQUEST_TIMEOUT = '30 seconds';

type ProviderJob = Schema.Top & { readonly DecodingServices: never };

export function providerRawJob<Job extends ProviderJob>(
  job: Job,
  toBoardRawJob: (
    job: Job['Type'],
    raw: Readonly<Record<string, unknown>>,
  ) => typeof BoardRawJob.Type,
) {
  return Schema.Record(Schema.String, Schema.Unknown).pipe(
    Schema.decodeTo(
      BoardRawJob,
      new SchemaTransformation.Transformation(
        SchemaGetter.transformEffect((raw, options) =>
          Schema.decodeUnknownEffect(job)(raw, options).pipe(
            Effect.map((decoded) => toBoardRawJob(decoded, raw)),
            Effect.mapError((error) => error.issue),
          ),
        ),
        SchemaGetter.forbidden(() => 'a raw_jobs row is not encoded back'),
      ),
    ),
  );
}

export const fetchProviderJson = Effect.fn('fetchProviderJson')(function* <
  Response extends ProviderJob,
>(request: {
  readonly provider: BoardProvider;
  readonly boardUrl: string;
  readonly apiUrl: string;
  readonly urlParams: Readonly<Record<string, string>>;
  readonly response: Response;
}) {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.transform((sendRequest) =>
      Effect.provideService(sendRequest, FetchHttpClient.RequestInit, {
        redirect: 'manual',
      }),
    ),
    HttpClient.filterStatusOk,
  );

  return yield* client
    .get(request.apiUrl, { urlParams: request.urlParams })
    .pipe(
      Effect.flatMap((response) => response.json),
      Effect.flatMap(Schema.decodeUnknownEffect(request.response)),
      Effect.timeout(REQUEST_TIMEOUT),
      Effect.mapError(
        (cause) =>
          new BoardFetchError({
            provider: request.provider,
            url: request.boardUrl,
            cause,
          }),
      ),
    );
});
