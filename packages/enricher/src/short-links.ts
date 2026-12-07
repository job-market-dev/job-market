import { Context, Duration, Effect, Layer } from 'effect';

import { ReadError } from './read-error.ts';

export const SHORT_LINK_READER = 'short-link';

const SHORT_HOSTS = new Set(['lnkd.in', 'www.lnkd.in']);

const EXPAND_TIMEOUT = Duration.seconds(10);

const TOO_MANY_REQUESTS = 429;
const FIRST_SERVER_ERROR = 500;
const FIRST_REDIRECT = 300;
const FIRST_AFTER_REDIRECTS = 400;

export function isShortLink(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed !== null && SHORT_HOSTS.has(parsed.hostname.toLowerCase());
}

function shortLinkError(message: string, cause?: unknown): ReadError {
  return new ReadError({
    reader: SHORT_LINK_READER,
    cause: new Error(message, { cause }),
  });
}

function redirectTarget(url: string, response: Response): string | null {
  const { status } = response;
  const location = response.headers.get('location');
  if (
    status < FIRST_REDIRECT ||
    status >= FIRST_AFTER_REDIRECTS ||
    location === null
  )
    return null;
  return URL.parse(location, url)?.href ?? null;
}

const expandWithFetch = Effect.fn('ShortLinks.expand')(function* (url: string) {
  const response = yield* Effect.tryPromise({
    try: async (signal) => fetch(url, { redirect: 'manual', signal }),
    catch: (cause) => shortLinkError(`Short link ${url} did not answer`, cause),
  }).pipe(
    Effect.timeoutOrElse({
      duration: EXPAND_TIMEOUT,
      orElse: () =>
        Effect.fail(
          shortLinkError(
            `Short link ${url} did not answer in ${Duration.format(EXPAND_TIMEOUT)}`,
          ),
        ),
    }),
  );
  yield* Effect.promise(async () => response.body?.cancel().catch(() => null));
  if (
    response.status === TOO_MANY_REQUESTS ||
    response.status >= FIRST_SERVER_ERROR
  ) {
    return yield* shortLinkError(
      `Short link ${url} answered ${String(response.status)}`,
    );
  }
  return redirectTarget(url, response);
});

export class ShortLinks extends Context.Service<
  ShortLinks,
  {
    readonly expand: (url: string) => Effect.Effect<string | null, ReadError>;
  }
>()('@job-market/enricher/ShortLinks') {
  static readonly layer = Layer.succeed(
    this,
    this.of({ expand: expandWithFetch }),
  );
}
