import {
  authors,
  Db,
  publicationLinks,
  publications,
  sources,
} from '@job-market/db';
import type {
  NewAuthorRow,
  NewPublicationLinkRow,
  NewPublicationRow,
} from '@job-market/db';
import { eq, sql } from 'drizzle-orm';
import { Clock, Effect } from 'effect';

import { contentHash } from './content-hash.ts';
import type {
  ConnectorId,
  PublicationLink,
  PublicationToStore,
} from './contract.ts';

export type PublicationsToStore = {
  readonly connector: ConnectorId;
  readonly sourceId: string;
  readonly cursor: unknown;
  readonly publications: readonly PublicationToStore[];
};

type NewPublication = {
  readonly row: NewPublicationRow;
  readonly links: readonly PublicationLink[];
};

function authorKey(connector: ConnectorId, externalId: string): string {
  return `${connector}:${externalId}`;
}

function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname.toLowerCase() : '';
}

function linkRows(
  publicationId: string,
  links: readonly PublicationLink[],
): NewPublicationLinkRow[] {
  return links.map((link, position) => ({
    ...link,
    publicationId,
    position,
    host: hostOf(link.targetUrl ?? link.url),
  }));
}

function authorRows(batch: PublicationsToStore): NewAuthorRow[] {
  const unique = new Map<string, NewAuthorRow>();
  for (const { author } of batch.publications) {
    if (author === null) continue;
    unique.set(authorKey(batch.connector, author.externalId), {
      connector: batch.connector,
      externalId: author.externalId,
      name: author.name,
      url: author.url,
      headline: author.headline,
    });
  }
  return [...unique.values()];
}

function firstOfEachPublication(
  batch: PublicationsToStore,
): PublicationToStore[] {
  const unique = new Map<string, PublicationToStore>();
  for (const publication of batch.publications)
    if (!unique.has(publication.externalId))
      unique.set(publication.externalId, publication);
  return [...unique.values()];
}

const upsertAuthors = Effect.fn('upsertAuthors')(function* (
  rows: readonly NewAuthorRow[],
  now: Date,
) {
  if (rows.length === 0) return new Map<string, string>();
  const db = yield* Db;
  const saved = yield* db
    .insert(authors)
    .values([...rows])
    .onConflictDoUpdate({
      target: [authors.connector, authors.externalId],
      set: {
        name: sql`excluded.name`,
        url: sql`excluded.url`,
        headline: sql`excluded.headline`,
        updatedAt: now,
      },
    })
    .returning({
      id: authors.id,
      connector: authors.connector,
      externalId: authors.externalId,
    });
  return new Map(
    saved.map((row) => [authorKey(row.connector, row.externalId), row.id]),
  );
});

function newPublication(
  batch: PublicationsToStore,
  publication: PublicationToStore,
  authorIds: ReadonlyMap<string, string>,
  now: Date,
): NewPublication {
  const authorId =
    publication.author === null
      ? null
      : (authorIds.get(
          authorKey(batch.connector, publication.author.externalId),
        ) ?? null);
  return {
    row: {
      sourceId: batch.sourceId,
      connector: batch.connector,
      externalId: publication.externalId,
      url: publication.url,
      content: publication.linked?.content ?? publication.content,
      contentHash: contentHash(publication.content),
      postedAt: publication.publishedAt ?? now,
      payload: publication.payload ?? null,
      status: 'pending',
      authorId,
    },
    links: publication.linked?.links ?? [],
  };
}

const addPublications = Effect.fn('addPublications')(function* (
  toAdd: readonly NewPublication[],
) {
  if (toAdd.length === 0) return [];
  const db = yield* Db;
  const saved = yield* db
    .insert(publications)
    .values(toAdd.map(({ row }) => row))
    .onConflictDoNothing({
      target: [publications.connector, publications.externalId],
    })
    .returning({ id: publications.id, externalId: publications.externalId });
  const ids = new Map(saved.map((row) => [row.externalId, row.id]));
  const links = toAdd.flatMap(({ row, links: linksToSave }) => {
    const id = ids.get(row.externalId);
    return id === undefined ? [] : linkRows(id, linksToSave);
  });
  if (links.length > 0) yield* db.insert(publicationLinks).values(links);
  return saved.map((row) => row.id);
});

const saveCursor = Effect.fn('saveCursor')(function* (
  sourceId: string,
  cursor: unknown,
) {
  const db = yield* Db;
  yield* db.update(sources).set({ cursor }).where(eq(sources.id, sourceId));
});

export const savePublications = Effect.fn('savePublications')(function* (
  batch: PublicationsToStore,
) {
  const now = new Date(yield* Clock.currentTimeMillis);
  const db = yield* Db;
  return yield* db.transaction(
    Effect.fnUntraced(function* () {
      const authorIds = yield* upsertAuthors(authorRows(batch), now);
      const inserted: readonly string[] = yield* addPublications(
        firstOfEachPublication(batch).map((publication) =>
          newPublication(batch, publication, authorIds, now),
        ),
      );
      yield* saveCursor(batch.sourceId, batch.cursor);
      return inserted;
    }),
  );
});
