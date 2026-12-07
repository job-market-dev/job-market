import { companies, companyKeys, Db, vacancies } from '@job-market/db';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { CompanyNotFoundError } from './company-not-found-error.ts';
import { lockKeys } from './resolve-company.ts';
import { SameCompanyError } from './same-company-error.ts';

export type MergeSummary = {
  readonly keys: number;
  readonly vacancies: number;
  readonly removed: string;
};

export const mergeCompanies = Effect.fn('mergeCompanies')(function* (
  fromId: string,
  intoId: string,
) {
  if (fromId === intoId) return yield* new SameCompanyError({ id: fromId });
  const db = yield* Db;
  return yield* db.transaction(
    Effect.fnUntraced(function* () {
      const keys = yield* db
        .select({ kind: companyKeys.kind, value: companyKeys.value })
        .from(companyKeys)
        .where(eq(companyKeys.companyId, fromId));
      yield* lockKeys(keys);

      const [from] = yield* db
        .select({ name: companies.name })
        .from(companies)
        .where(eq(companies.id, fromId))
        .for('update');
      if (from === undefined)
        return yield* new CompanyNotFoundError({ id: fromId });
      const [into] = yield* db
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.id, intoId))
        .for('key share');
      if (into === undefined)
        return yield* new CompanyNotFoundError({ id: intoId });

      const movedKeys = yield* db
        .update(companyKeys)
        .set({ companyId: intoId })
        .where(eq(companyKeys.companyId, fromId))
        .returning({ kind: companyKeys.kind });
      const movedVacancies = yield* db
        .update(vacancies)
        .set({ companyId: intoId })
        .where(eq(vacancies.companyId, fromId))
        .returning({ id: vacancies.id });
      yield* db.delete(companies).where(eq(companies.id, fromId));
      const summary: MergeSummary = {
        keys: movedKeys.length,
        vacancies: movedVacancies.length,
        removed: from.name,
      };
      return summary;
    }),
  );
});
