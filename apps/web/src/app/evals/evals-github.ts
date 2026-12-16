import { Config, Context, Effect, Layer, Schema } from 'effect';
import type { Redacted } from 'effect';
import {
  FetchHttpClient,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
} from 'effect/http';

import { EVALS_REPO } from './evals-links.ts';

const API = `https://api.github.com/repos/${EVALS_REPO}`;
const REQUEST_TIMEOUT = '30 seconds';
const NOT_FOUND = 404;

type Freshness = 'immutable' | 'live' | { readonly seconds: number };

function requestInit(freshness: Freshness): RequestInit {
  if (freshness === 'immutable') return { cache: 'force-cache' };
  if (freshness === 'live') return { cache: 'no-store' };
  return { next: { revalidate: freshness.seconds } };
}

function apiRequest(
  token: Redacted.Redacted,
  request: HttpClientRequest.HttpClientRequest,
): HttpClientRequest.HttpClientRequest {
  return request.pipe(
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.setHeader('x-github-api-version', '2022-11-28'),
  );
}

export class EvalsGitHub extends Context.Service<EvalsGitHub>()(
  '@job-market/web/EvalsGitHub',
  {
    make: Effect.gen(function* () {
      const token = yield* Config.Redacted('GITHUB_DISPATCH_TOKEN');
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.filterStatusOk,
      );

      const send = (
        request: HttpClientRequest.HttpClientRequest,
        freshness: Freshness,
      ) =>
        client
          .execute(apiRequest(token, request))
          .pipe(
            Effect.provideService(
              FetchHttpClient.RequestInit,
              requestInit(freshness),
            ),
            Effect.timeout(REQUEST_TIMEOUT),
          );

      const json = Effect.fn('EvalsGitHub.json')(function* <A>(
        path: string,
        schema: Schema.Decoder<A>,
        freshness: Freshness,
      ) {
        const response = yield* send(
          HttpClientRequest.get(`${API}/${path}`).pipe(
            HttpClientRequest.acceptJson,
          ),
          freshness,
        );
        const body = yield* response.json;
        return yield* Schema.decodeUnknownEffect(schema)(body);
      });

      const file = Effect.fn('EvalsGitHub.file')(function* (
        ref: string,
        path: string,
        freshness: Freshness = 'immutable',
      ) {
        const response = yield* send(
          HttpClientRequest.get(`${API}/contents/${path}`, {
            urlParams: { ref },
          }).pipe(HttpClientRequest.accept('application/vnd.github.raw')),
          freshness,
        );
        return yield* response.text;
      });

      const fileIfExists = Effect.fn('EvalsGitHub.fileIfExists')(function* (
        ref: string,
        path: string,
      ) {
        return yield* file(ref, path).pipe(
          Effect.catchIf(
            (error) =>
              HttpClientError.isHttpClientError(error) &&
              error.response?.status === NOT_FOUND,
            () => Effect.succeed(null),
          ),
        );
      });

      const bytes = Effect.fn('EvalsGitHub.bytes')(function* (path: string) {
        const response = yield* send(
          HttpClientRequest.get(`${API}/${path}`),
          'immutable',
        );
        return new Uint8Array(yield* response.arrayBuffer);
      });

      const post = Effect.fn('EvalsGitHub.post')(function* (
        path: string,
        body: Readonly<Record<string, unknown>>,
      ) {
        yield* send(
          HttpClientRequest.post(`${API}/${path}`).pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyJsonUnsafe(body),
          ),
          'live',
        );
      });

      return { json, file, fileIfExists, bytes, post };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
