import { Db, vacancies } from '@job-market/database';
import type { SQL } from 'drizzle-orm';
import { asc, desc, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import type { SearchQuery, SearchScope, SearchSort } from '../types.ts';

const SEARCH_QUERY_MAX_LENGTH = 200;

export function searchTsqueryOf(
  search: Pick<SearchQuery, 'q'> | undefined,
): SQL | undefined {
  const q = search?.q.trim().slice(0, SEARCH_QUERY_MAX_LENGTH) ?? '';
  if (q === '') return undefined;
  return sql`websearch_to_tsquery('russian'::regconfig, ${q})`;
}

function titleMatchOf(tsquery: SQL): SQL {
  return sql`ts_filter(${vacancies.searchVector}, '{a}') @@ ${tsquery}`;
}

export function searchConditionOf(
  tsquery: SQL | undefined,
  scope: SearchScope = 'all',
): SQL | undefined {
  if (tsquery === undefined) return undefined;
  if (scope === 'title') return titleMatchOf(tsquery);
  return sql`${vacancies.searchVector} @@ ${tsquery}`;
}

export function listOrderOf(
  tsquery: SQL | undefined,
  sort: SearchSort = 'relevance',
): readonly SQL[] {
  const newest = [desc(vacancies.postedAt), asc(vacancies.id)];
  if (tsquery === undefined || sort === 'new') return newest;
  return [
    desc(titleMatchOf(tsquery)),
    desc(sql`ts_rank(${vacancies.searchVector}, ${tsquery})`),
    ...newest,
  ];
}

export const matchedWords = Effect.fn('matchedWords')(function* (
  words: readonly string[],
  tsquery: SQL,
) {
  if (words.length === 0) return new Set<string>();
  const db = yield* Db;
  const positive = sql`querytree(${tsquery})`;
  const wordLexemes = sql`plainto_tsquery('russian'::regconfig, word)`;
  const rows = yield* db
    .select({ word: sql<string>`word` })
    .from(
      sql`unnest(array[${sql.join(
        words.map((word) => sql`${word}`),
        sql`, `,
      )}]::text[]) as word`,
    )
    .where(
      sql`${positive} <> 'T' and numnode(${wordLexemes}) > 0 and ${positive}::tsquery @> ${wordLexemes}`,
    );
  return new Set(rows.map(({ word }) => word));
});
