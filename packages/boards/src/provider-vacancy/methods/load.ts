import { Db, boards, companies, providerVacancies } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import type { ProviderVacancyToParse } from '../provider-vacancy.ts';

const TO_PARSE_COLUMNS = {
  id: providerVacancies.id,
  status: providerVacancies.status,
  vacancyId: providerVacancies.vacancyId,
  contentHash: providerVacancies.contentHash,
  url: providerVacancies.url,
  title: providerVacancies.title,
  locations: providerVacancies.locations,
  workplace: providerVacancies.workplace,
  salaryMin: providerVacancies.salaryMin,
  salaryMax: providerVacancies.salaryMax,
  salaryCurrency: providerVacancies.salaryCurrency,
  salaryPeriod: providerVacancies.salaryPeriod,
  content: providerVacancies.content,
  publishedAt: providerVacancies.publishedAt,
  expiresAt: providerVacancies.expiresAt,
  closedAt: providerVacancies.closedAt,
  boardName: boards.name,
  companyId: boards.companyId,
  companyName: companies.name,
};

export const load = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('ProviderVacancies.load')(function* (
    providerVacancyId: string,
  ) {
    const [row]: readonly ProviderVacancyToParse[] = yield* db
      .select(TO_PARSE_COLUMNS)
      .from(providerVacancies)
      .innerJoin(boards, eq(boards.id, providerVacancies.boardId))
      .innerJoin(companies, eq(companies.id, boards.companyId))
      .where(eq(providerVacancies.id, providerVacancyId));
    return row;
  });
});
