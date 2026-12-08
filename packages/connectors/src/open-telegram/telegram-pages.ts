import { Context, Duration, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { parseChannelPage } from './parse-page.ts';
import type { ChannelPage } from './parse-page.ts';
import type { TelegramPageError } from './telegram-page-error.ts';
import { TelegramRequestError } from './telegram-request-error.ts';

const BASE_URL = 'https://t.me';
const REQUEST_TIMEOUT = Duration.seconds(15);

export type TelegramPagesShape = {
  readonly fetchPage: (
    channel: string,
    before?: number,
  ) => Effect.Effect<ChannelPage, TelegramRequestError | TelegramPageError>;
};

export class TelegramPages extends Context.Service<
  TelegramPages,
  TelegramPagesShape
>()('@job-market/connectors/TelegramPages', {
  make: Effect.gen(function* () {
    const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
    return {
      fetchPage: Effect.fn('TelegramPages.fetchPage')(function* (
        rawChannel: string,
        before?: number,
      ) {
        const channel = rawChannel.replace(/^@/u, '').toLowerCase();
        const html = yield* client
          .get(`${BASE_URL}/s/${encodeURIComponent(channel)}`, {
            urlParams: before === undefined ? {} : { before: String(before) },
            accept: 'text/html',
          })
          .pipe(
            Effect.flatMap((response) => response.text),
            Effect.timeout(REQUEST_TIMEOUT),
            Effect.mapError(
              (cause) => new TelegramRequestError({ channel, cause }),
            ),
          );
        return yield* Effect.fromResult(parseChannelPage(html, channel));
      }),
    };
  }),
}) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
