import type { ConnectorId } from '@job-market/connectors';
import { authors, Db, publications } from '@job-market/db';
import type { AuthorRow, NewPublicationRow } from '@job-market/db';
import { and, asc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { Effect, Option } from 'effect';

export type ClaimedPublication = {
  readonly id: string;
  readonly connector: ConnectorId;
  readonly content: string;
  readonly postedAt: Date;
  readonly author: Readonly<
    Pick<AuthorRow, 'name' | 'url' | 'headline'>
  > | null;
  readonly attempts: number;
  readonly contentHash: string;
};

export type PublicationClaim = {
  readonly now: Date;
  readonly staleBefore: Date;
  readonly connectorIds: readonly ConnectorId[];
};

export type PublicationState = Readonly<
  Partial<
    Pick<
      NewPublicationRow,
      'status' | 'lastError' | 'processedAt' | 'duplicateOfId'
    >
  >
>;

export const claimPublication = Effect.fn('claimPublication')(function* (
  id: string,
  claim: PublicationClaim,
) {
  const { now, staleBefore, connectorIds } = claim;
  if (connectorIds.length === 0) return Option.none<ClaimedPublication>();
  const db = yield* Db;
  const [row] = yield* db
    .update(publications)
    .set({
      status: 'processing',
      attempts: sql`${publications.attempts} + 1`,
      claimedAt: now,
    })
    .where(
      and(
        eq(publications.id, id),
        inArray(publications.connector, [...connectorIds]),
        or(
          eq(publications.status, 'pending'),
          and(
            eq(publications.status, 'processing'),
            lt(publications.claimedAt, staleBefore),
          ),
        ),
      ),
    )
    .returning({
      id: publications.id,
      connector: publications.connector,
      content: publications.content,
      postedAt: publications.postedAt,
      attempts: publications.attempts,
      contentHash: publications.contentHash,
      author: sql<ClaimedPublication['author']>`(
        select json_build_object('name', ${authors.name}, 'url', ${authors.url}, 'headline', ${authors.headline})
        from ${authors} where ${authors.id} = ${publications.authorId}
      )`,
    });
  return Option.fromNullishOr(row);
});

export const findOriginal = Effect.fn('findOriginal')(function* (
  contentHash: string,
) {
  const db = yield* Db;
  const [row] = yield* db
    .select({ id: publications.id })
    .from(publications)
    .where(
      and(
        eq(publications.contentHash, contentHash),
        inArray(publications.status, ['vacancy', 'not_vacancy']),
      ),
    )
    .orderBy(asc(publications.postedAt), asc(publications.id))
    .limit(1);
  return Option.map(Option.fromNullishOr(row), ({ id }) => id);
});

export const updatePublicationState = Effect.fn('updatePublicationState')(
  function* (id: string, state: PublicationState) {
    const db = yield* Db;
    yield* db
      .update(publications)
      .set({ ...state })
      .where(
        and(eq(publications.id, id), eq(publications.status, 'processing')),
      );
  },
);
