import type * as database from '@job-market/database';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import type { NewVacancy } from '../types.ts';
import { vacancyFingerprint } from './fingerprint.ts';
import type { LocatedPlaces } from './places.ts';
import type { SalaryMonthUsd } from './salary.ts';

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
      weightedText(fields.skills.map((skill) => skill.raw).join('\n'), 'B'),
      weightedText(described, 'C'),
      weightedText(newVacancy.sourceDescription, 'D'),
    ],
    sql` || `,
  );
}

export function newVacancyOf(
  newVacancy: NewVacancy,
  places: LocatedPlaces,
  occupationId: string,
  monthUsd: SalaryMonthUsd,
): Omit<database.NewVacancy, 'searchVector'> {
  const { fields } = newVacancy;
  return {
    source: newVacancy.source,
    sourceUrl: newVacancy.sourceUrl,
    sourceName: newVacancy.sourceName,
    postedAt: newVacancy.postedAt,
    expiresAt: newVacancy.expiresAt,
    companyId: newVacancy.companyId,
    language: fields.language,
    fingerprint: vacancyFingerprint(fields),
    title: fields.title,
    occupationId,
    suggestedOccupation: fields.suggestedOccupation,
    seniorities: [...fields.seniorities],
    experienceYearsMin: fields.experienceYearsMin,
    company: fields.company,
    companyUrl: fields.companyUrl,
    hiringParty: fields.hiringParty,
    workplace: fields.workplace,
    isRemoteFromAnywhere: places.isRemoteFromAnywhere,
    locations: [...places.raws],
    workHours: [...fields.workHours],
    contractTypes: [...fields.contractTypes],
    salaryMin: fields.salary?.min ?? null,
    salaryMax: fields.salary?.max ?? null,
    salaryCurrency: fields.salary?.currency ?? null,
    salaryPeriod: fields.salary?.period ?? null,
    salaryGross: fields.salary?.gross ?? null,
    salaryRaw: fields.salary?.raw ?? null,
    salaryMonthMinUsd: monthUsd.min,
    salaryMonthMaxUsd: monthUsd.max,
    salarySource: newVacancy.salarySource,
    equity: fields.equity,
    languages: fields.languages,
    relocation: fields.relocation,
    visaSponsorship: fields.visaSponsorship,
    apply: fields.apply,
    summary: fields.summary,
    responsibilities: [...fields.responsibilities],
    requirements: [...fields.requirements],
    benefits: [...fields.benefits],
  };
}
