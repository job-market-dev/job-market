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
import { Clock, Context, Effect, Layer } from 'effect';

import { contentHash } from './content-hash.ts';
import type {
  ConnectorId,
  ParsedPublication,
  PublicationLink,
} from './contract.ts';

export type PublicationsToStore = {
  readonly connector: ConnectorId;
  readonly sourceId: string;
  readonly cursor: unknown;
  readonly publications: readonly ParsedPublication[];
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

function hasLetters(publication: ParsedPublication): boolean {
  return /\p{L}/u.test(publication.linked?.content ?? publication.content);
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

function authorRows(
  connector: ConnectorId,
  toWrite: readonly ParsedPublication[],
): NewAuthorRow[] {
  const unique = new Map<string, NewAuthorRow>();
  for (const { author } of toWrite) {
    if (author === null) continue;
    unique.set(authorKey(connector, author.externalId), {
      connector,
      externalId: author.externalId,
      name: author.name,
      url: author.url,
      headline: author.headline,
    });
  }
  return [...unique.values()];
}

function publicationsToWrite(batch: PublicationsToStore): ParsedPublication[] {
  const unique = new Map<string, ParsedPublication>();
  for (const publication of batch.publications)
    if (hasLetters(publication) && !unique.has(publication.externalId))
      unique.set(publication.externalId, publication);
  return [...unique.values()];
}

function newPublication(
  batch: PublicationsToStore,
  publication: ParsedPublication,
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

export class PublicationStore extends Context.Service<PublicationStore>()(
  '@job-market/connectors/PublicationStore',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;

      const upsertAuthors = Effect.fn('upsertAuthors')(function* (
        rows: readonly NewAuthorRow[],
        now: Date,
      ) {
        if (rows.length === 0) return new Map<string, string>();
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
          saved.map((row) => [
            authorKey(row.connector, row.externalId),
            row.id,
          ]),
        );
      });

      const addPublications = Effect.fn('addPublications')(function* (
        toAdd: readonly NewPublication[],
      ) {
        if (toAdd.length === 0) return [];
        const saved = yield* db
          .insert(publications)
          .values(toAdd.map(({ row }) => row))
          .onConflictDoNothing({
            target: [publications.connector, publications.externalId],
          })
          .returning({
            id: publications.id,
            externalId: publications.externalId,
          });
        const ids = new Map(saved.map((row) => [row.externalId, row.id]));
        const links = toAdd.flatMap(({ row, links: linksToSave }) => {
          const id = ids.get(row.externalId);
          return id === undefined ? [] : linkRows(id, linksToSave);
        });
        if (links.length > 0) yield* db.insert(publicationLinks).values(links);
        return saved.map((row) => row.id);
      });

      return {
        save: Effect.fn('PublicationStore.save')(function* (
          batch: PublicationsToStore,
        ) {
          const now = new Date(yield* Clock.currentTimeMillis);
          const toWrite = publicationsToWrite(batch);
          return yield* db.transaction(
            Effect.fnUntraced(function* () {
              const authorIds = yield* upsertAuthors(
                authorRows(batch.connector, toWrite),
                now,
              );
              const inserted: readonly string[] = yield* addPublications(
                toWrite.map((publication) =>
                  newPublication(batch, publication, authorIds, now),
                ),
              );
              yield* db
                .update(sources)
                .set({ cursor: batch.cursor })
                .where(eq(sources.id, batch.sourceId));
              return inserted;
            }),
          );
        }),
      };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
