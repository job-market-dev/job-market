import { isOutOfCredits } from '@job-market/apify';
import { Enricher } from '@job-market/enricher';
import type { Enrichment, LinkReport } from '@job-market/enricher';
import { Clock, Context, Duration, Effect, Layer } from 'effect';

import type {
  ParsedPublication,
  PublicationLink,
  SourceRead,
} from './contract.ts';

export const MAX_ENRICH_ATTEMPTS = 3;

export const ENRICH_RETRY_MIN = Duration.seconds(60);

function linkErrorLine(error: Error): string {
  const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
  return `${error.message}${cause}`.split('\n')[0] ?? error.message;
}

function toLink(link: LinkReport): PublicationLink {
  return {
    url: link.url,
    targetUrl: link.target,
    status: link.status,
    reader: link.reader,
    error: link.error === null ? null : linkErrorLine(link.error),
  };
}

const hasFailure = (enrichment: Enrichment): boolean =>
  enrichment.links.some((link) => link.status === 'failed');

const isOutOfCreditsFailure = (enrichment: Enrichment | undefined): boolean =>
  enrichment?.links.some(
    (link) => link.error !== null && isOutOfCredits(link.error.cause),
  ) === true;

function withLinkedContent(
  publication: ParsedPublication,
  enrichment: Enrichment | undefined,
): ParsedPublication {
  if (enrichment === undefined) return publication;
  return {
    ...publication,
    linked: {
      content: enrichment.text,
      links: enrichment.links.map((link) => toLink(link)),
    },
  };
}

const logFailedLinks = Effect.fnUntraced(
  function* (
    publications: readonly ParsedPublication[],
    enrichments: readonly Enrichment[],
  ) {
    for (const [index, enrichment] of enrichments.entries()) {
      for (const link of enrichment.links) {
        if (link.status !== 'failed') continue;
        yield* Effect.logWarning('Linked content fetch failed', {
          kind: link.reader,
          id: publications[index]?.externalId,
          url: link.url,
          err: link.error,
        });
      }
    }
  },
  Effect.annotateLogs({ module: 'connectors' }),
);

export class LinkReader extends Context.Service<LinkReader>()(
  '@job-market/connectors/LinkReader',
  {
    make: Effect.gen(function* () {
      const { enrich } = yield* Enricher;

      const enrichWithRetries = Effect.fn('enrichWithRetries')(function* (
        texts: readonly string[],
        deadline: number,
      ) {
        const results = [...(yield* enrich(texts))];
        for (let attempt = 1; attempt < MAX_ENRICH_ATTEMPTS; attempt += 1) {
          const failed = results.flatMap((result, index) =>
            hasFailure(result) ? [index] : [],
          );
          if (failed.length === 0) break;
          const now = yield* Clock.currentTimeMillis;
          const outOfCredits = failed.some((index) =>
            isOutOfCreditsFailure(results[index]),
          );
          if (
            outOfCredits ||
            deadline - now < Duration.toMillis(ENRICH_RETRY_MIN)
          )
            break;

          const retried = yield* enrich(
            failed.map((index) => results[index]?.text ?? ''),
          );
          for (const [position, index] of failed.entries()) {
            const result = retried[position];
            if (result !== undefined) results[index] = result;
          }
        }
        return results;
      });

      return {
        readLinks: Effect.fn('LinkReader.readLinks')(function* (
          read: SourceRead,
          deadline: number,
        ) {
          const { publications } = read;
          if (publications.length === 0) return read;
          const enrichments = yield* enrichWithRetries(
            publications.map((publication) => publication.content),
            deadline,
          );
          yield* logFailedLinks(publications, enrichments);
          return {
            ...read,
            publications: publications.map((publication, index) =>
              withLinkedContent(publication, enrichments[index]),
            ),
          };
        }),
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Enricher.layer),
  );
}
