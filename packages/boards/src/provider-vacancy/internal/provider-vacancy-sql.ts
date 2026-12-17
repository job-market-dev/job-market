import { providerVacancies } from '@job-market/database';
import { and, eq, isNull, sql } from 'drizzle-orm';

export const IS_OPEN = isNull(providerVacancies.closedAt);

export const PARSE_FINISHED = {
  attempts: sql`${providerVacancies.attempts} + 1`,
  processedAt: sql`now()`,
  updatedAt: sql`now()`,
};

export function pendingWithHash(
  providerVacancyId: string,
  contentHash: string,
) {
  return and(
    eq(providerVacancies.id, providerVacancyId),
    eq(providerVacancies.status, 'pending'),
    eq(providerVacancies.contentHash, contentHash),
  );
}
