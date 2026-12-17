import { providerVacancies } from '@job-market/database';
import { createSelectSchema } from 'drizzle-orm/effect-schema';
import { Struct } from 'effect';

export const NewProviderVacancy = createSelectSchema(
  providerVacancies,
).mapFields(
  Struct.pick([
    'externalId',
    'url',
    'title',
    'locations',
    'workplace',
    'salaryMin',
    'salaryMax',
    'salaryCurrency',
    'salaryPeriod',
    'content',
    'publishedAt',
    'expiresAt',
    'raw',
    'contentHash',
  ]),
);
export type NewProviderVacancy = typeof NewProviderVacancy.Type;
