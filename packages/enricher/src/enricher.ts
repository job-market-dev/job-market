import type { LinkStatus } from '@job-market/db/values';
import { Context, Effect, Layer, Result } from 'effect';

import { ReadError } from './read-error.ts';
import type { Reader } from './reader.ts';
import { Readers } from './readers/index.ts';
import { formatSection, sectionUrls, stripSections } from './section.ts';
import { isShortLink, SHORT_LINK_READER, ShortLinks } from './short-links.ts';

const MAX_LINKS_PER_TEXT = 3;

const MAX_SHORT_LINKS_PER_TEXT = 10;

export type LinkReport = {
  readonly url: string;
  readonly target: string | null;
  readonly status: LinkStatus;
  readonly reader: string | null;
  readonly error: ReadError | null;
};

export type Enrichment = {
  readonly text: string;
  readonly links: readonly LinkReport[];
};

type Page = { readonly reader: Reader; readonly id: string };

type PageDecision =
  | { readonly kind: 'fetch'; readonly page: Page }
  | { readonly kind: 'done'; readonly reader: string | null };

type PlannedLink =
  | { readonly kind: 'settled'; readonly report: LinkReport }
  | {
      readonly kind: 'fetch';
      readonly url: string;
      readonly target: string | null;
      readonly page: Page;
      readonly writesSection: boolean;
    };

type AuthorLinks = {
  readonly text: string;
  readonly links: readonly {
    readonly url: string;
    readonly hasSection: boolean;
  }[];
  readonly shortToExpand: ReadonlySet<string>;
  readonly shortOverLimit: ReadonlySet<string>;
};

type TextPlan = {
  readonly text: string;
  readonly links: readonly PlannedLink[];
};

type Expansions = ReadonlyMap<string, Result.Result<string | null, ReadError>>;

type PageLookup = (page: Page) => Result.Result<string | null, ReadError>;

const URL_PATTERN = /https?:\/\/[^\s<>()[\]"'`]+/gu;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/u;

function extractUrls(text: string): string[] {
  const urls = new Set<string>();
  for (const [url] of text.matchAll(URL_PATTERN))
    urls.add(url.replace(TRAILING_PUNCTUATION, ''));
  return [...urls];
}

function recognize(url: string, readers: readonly Reader[]): Page | null {
  for (const reader of readers) {
    const id = reader.parseUrl(url);
    if (id !== null) return { reader, id };
  }
  return null;
}

function authorLinks(text: string): AuthorLinks {
  const withSection = sectionUrls(text);
  const urls = extractUrls(stripSections(text));
  const short = urls.filter((url) => !withSection.has(url) && isShortLink(url));
  return {
    text,
    links: urls.map((url) => ({ url, hasSection: withSection.has(url) })),
    shortToExpand: new Set(short.slice(0, MAX_SHORT_LINKS_PER_TEXT)),
    shortOverLimit: new Set(short.slice(MAX_SHORT_LINKS_PER_TEXT)),
  };
}

function settled(report: LinkReport): PlannedLink {
  return { kind: 'settled', report };
}

function unreadShortLink(
  url: string,
  status: LinkStatus,
  error: ReadError | null,
): PlannedLink {
  return settled({
    url,
    target: null,
    status,
    reader: SHORT_LINK_READER,
    error,
  });
}

function planText(
  { text, links, shortToExpand, shortOverLimit }: AuthorLinks,
  expansions: Expansions,
  readers: readonly Reader[],
): TextPlan {
  const decisionByPage = new Map<string, PageDecision>();
  const planLink = (url: string, hasSection: boolean): PlannedLink => {
    if (shortOverLimit.has(url))
      return unreadShortLink(url, 'over_limit', null);
    const expansion = shortToExpand.has(url) ? expansions.get(url) : undefined;
    if (expansion !== undefined && Result.isFailure(expansion))
      return unreadShortLink(url, 'failed', expansion.failure);
    if (expansion?.success === null)
      return unreadShortLink(url, 'no_data', null);
    const target = expansion?.success ?? null;
    const page = recognize(target ?? url, readers);
    const base = { url, target, error: null };
    if (page === null && !hasSection)
      return settled({ ...base, status: 'unsupported', reader: null });
    const pageKey =
      page === null ? `\u0000${url}` : `${page.reader.kind}\u0000${page.id}`;
    const known = decisionByPage.get(pageKey);
    let decision: PageDecision;
    if (known !== undefined) decision = known;
    else if (hasSection || page === null)
      decision = { kind: 'done', reader: page?.reader.kind ?? null };
    else if (decisionByPage.size >= MAX_LINKS_PER_TEXT)
      return settled({
        ...base,
        status: 'over_limit',
        reader: page.reader.kind,
      });
    else decision = { kind: 'fetch', page };
    decisionByPage.set(pageKey, decision);
    if (decision.kind === 'done')
      return settled({ ...base, status: 'read', reader: decision.reader });
    return {
      kind: 'fetch',
      url,
      target,
      page: decision.page,
      writesSection: known === undefined,
    };
  };
  return {
    text,
    links: links.map(({ url, hasSection }) => planLink(url, hasSection)),
  };
}

function pageIdsByReader(plans: readonly TextPlan[]): Map<Reader, Set<string>> {
  const idsByReader = new Map<Reader, Set<string>>();
  for (const { links } of plans) {
    for (const link of links) {
      if (link.kind !== 'fetch') continue;
      const ids = idsByReader.get(link.page.reader) ?? new Set<string>();
      ids.add(link.page.id);
      idsByReader.set(link.page.reader, ids);
    }
  }
  return idsByReader;
}

function fetchFrom(reader: Reader, ids: readonly string[]) {
  return Effect.suspend(() => reader.fetch(ids)).pipe(
    Effect.catchDefect((defect) =>
      Effect.fail(new ReadError({ reader: reader.kind, cause: defect })),
    ),
  );
}

const readPages = Effect.fn('readPages')(function* (
  plans: readonly TextPlan[],
) {
  const failures = new Map<Reader, ReadError>();
  const bodies = new Map<Reader, ReadonlyMap<string, string>>();
  yield* Effect.forEach(
    pageIdsByReader(plans),
    ([reader, ids]) =>
      fetchFrom(reader, [...ids]).pipe(
        Effect.match({
          onFailure: (error) => failures.set(reader, error),
          onSuccess: (read) => bodies.set(reader, read),
        }),
      ),
    { concurrency: 'unbounded', discard: true },
  );
  return ({ reader, id }: Page): Result.Result<string | null, ReadError> => {
    const failure = failures.get(reader);
    if (failure !== undefined) return Result.fail(failure);
    const body = bodies.get(reader)?.get(id);
    return Result.succeed(
      body === undefined || body.trim() === '' ? null : body,
    );
  };
});

function enrichText({ text, links }: TextPlan, lookup: PageLookup): Enrichment {
  let enriched = text;
  const reports: LinkReport[] = [];
  for (const link of links) {
    if (link.kind === 'settled') {
      reports.push(link.report);
      continue;
    }
    const base = {
      url: link.url,
      target: link.target,
      reader: link.page.reader.kind,
    };
    const result = lookup(link.page);
    if (Result.isFailure(result))
      reports.push({ ...base, status: 'failed', error: result.failure });
    else if (result.success === null)
      reports.push({ ...base, status: 'no_data', error: null });
    else {
      reports.push({ ...base, status: 'read', error: null });
      if (link.writesSection)
        enriched += formatSection(
          link.page.reader.label,
          link.url,
          result.success,
        );
    }
  }
  return { text: enriched, links: reports };
}

export class Enricher extends Context.Service<Enricher>()(
  '@job-market/enricher/Enricher',
  {
    make: Effect.gen(function* () {
      const readers = yield* Readers;
      const shortLinks = yield* ShortLinks;

      const expandAll = (urls: Iterable<string>) =>
        Effect.forEach(
          urls,
          (url) =>
            shortLinks.expand(url).pipe(
              Effect.result,
              Effect.map((result) => [url, result] as const),
            ),
          { concurrency: 'unbounded' },
        ).pipe(Effect.map((entries): Expansions => new Map(entries)));

      return {
        enrich: Effect.fn('Enricher.enrich')(function* (
          texts: readonly string[],
        ) {
          const parsed = texts.map((text) => authorLinks(text));
          const expansions = yield* expandAll(
            new Set(parsed.flatMap(({ shortToExpand }) => [...shortToExpand])),
          );
          const plans = parsed.map((links) =>
            planText(links, expansions, readers),
          );
          const lookup = yield* readPages(plans);
          return plans.map((plan) => enrichText(plan, lookup));
        }),
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Readers.layer),
    Layer.provide(ShortLinks.layer),
  );
}
