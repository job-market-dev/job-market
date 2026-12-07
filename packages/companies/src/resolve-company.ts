import { companies, companyKeys, Db } from '@job-market/db';
import { and, eq, or, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { keysOf } from './company-keys.ts';
import type { CompanyKey } from './company-keys.ts';

export type CompanyInput = {
  readonly company: string | null;
  readonly companyUrl: string | null;
};

export type CompanyMatch = {
  readonly companyId: string;
  readonly created: boolean;
};

const keyText = (key: CompanyKey): string => `${key.kind}:${key.value}`;

export const lockKeys = Effect.fn('lockKeys')(function* (
  keys: readonly CompanyKey[],
) {
  const db = yield* Db;
  const texts = [...new Set(keys.map((key) => keyText(key)))].toSorted();
  for (const text of texts) {
    yield* db.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${text}, 0))`,
    );
  }
});

function newCompanyName(
  input: CompanyInput,
  keys: readonly CompanyKey[],
): string {
  const company = input.company?.trim() ?? '';
  if (company !== '') return company;
  const [first] = keys;
  if (first === undefined)
    throw new Error('A company without keys is never created');
  return first.kind === 'linkedin'
    ? first.value.replace(/^company\//u, '')
    : first.value;
}

const findOwners = Effect.fn('findOwners')(function* (
  keys: readonly CompanyKey[],
) {
  const db = yield* Db;
  const found = yield* db
    .select({
      kind: companyKeys.kind,
      value: companyKeys.value,
      companyId: companyKeys.companyId,
    })
    .from(companyKeys)
    .where(
      or(
        ...keys.map((key) =>
          and(eq(companyKeys.kind, key.kind), eq(companyKeys.value, key.value)),
        ),
      ),
    );
  return (key: CompanyKey): string | undefined =>
    found.find((row) => row.kind === key.kind && row.value === key.value)
      ?.companyId;
});

const createCompany = Effect.fn('createCompany')(function* (name: string) {
  const db = yield* Db;
  const [company] = yield* db
    .insert(companies)
    .values({ name })
    .returning({ id: companies.id });
  if (company === undefined)
    return yield* Effect.die(new Error('Company insert returned no row'));
  return company.id;
});

export const resolveCompany = Effect.fn('resolveCompany')(
  function* (input: CompanyInput) {
    const keys = keysOf(input.company, input.companyUrl);
    if (keys.length === 0) return null;
    yield* lockKeys(keys);

    const owner = yield* findOwners(keys);
    const existing = keys
      .map((key) => owner(key))
      .find((id) => id !== undefined);
    const companyId =
      existing ?? (yield* createCompany(newCompanyName(input, keys)));

    const missing = keys.filter((key) => owner(key) === undefined);
    if (missing.length > 0) {
      const db = yield* Db;
      yield* db.insert(companyKeys).values(
        missing.map((key) => ({
          kind: key.kind,
          value: key.value,
          companyId,
        })),
      );
    }
    for (const key of keys) {
      const other = owner(key);
      if (other !== undefined && other !== companyId) {
        yield* Effect.logWarning('company key conflict', {
          kind: key.kind,
          value: key.value,
          companyId,
          keyCompanyId: other,
        });
      }
    }
    const match: CompanyMatch = { companyId, created: existing === undefined };
    return match;
  },
  Effect.annotateLogs({ module: 'companies' }),
);
