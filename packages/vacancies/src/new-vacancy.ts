import type { SalarySource, VacancySource } from '@job-market/database/values';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import type { VacancyFields } from './vacancy-fields.ts';
import type { LocatedPlaces } from './vacancy-places.ts';

export type NewVacancy = {
  readonly source: VacancySource;
  readonly sourceUrl: string;
  readonly sourceName: string;
  readonly postedAt: Date;
  readonly expiresAt: Date | null;
  readonly companyId: string | null;
  readonly places: LocatedPlaces;
  readonly salarySource: SalarySource | null;
  readonly sourceDescription: string;
  readonly fields: typeof VacancyFields.Type;
};

type SearchWeight = 'A' | 'B' | 'C' | 'D';

function weightedText(text: string, weight: SearchWeight): SQL {
  return sql`setweight(to_tsvector('russian'::regconfig, ${text}::text) || to_tsvector('english'::regconfig, ${text}::text), ${sql.raw(`'${weight}'`)})`;
}

export function searchVectorOf(newVacancy: NewVacancy): SQL {
  const { fields } = newVacancy;
  const described = [
    fields.summary,
    ...fields.responsibilities,
    ...fields.requirements,
    ...fields.benefits,
  ].join('\n');
  return sql.join(
    [
      weightedText(fields.title, 'A'),
      weightedText(fields.company ?? '', 'B'),
      weightedText(described, 'C'),
      weightedText(newVacancy.sourceDescription, 'D'),
    ],
    sql` || `,
  );
}
