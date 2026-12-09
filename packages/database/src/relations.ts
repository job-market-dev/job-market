import { defineRelations } from 'drizzle-orm';

import * as schema from './schema/index.ts';

export const relations = defineRelations(schema, (r) => ({
  vacancies: {
    duplicateOf: r.one.vacancies({
      from: r.vacancies.duplicateOfId,
      to: r.vacancies.id,
      alias: 'duplicate',
    }),
    duplicates: r.many.vacancies({ alias: 'duplicate' }),
    linkedCompany: r.one.companies({
      from: r.vacancies.companyId,
      to: r.companies.id,
    }),
  },
  companies: {
    vacancies: r.many.vacancies(),
  },
}));
