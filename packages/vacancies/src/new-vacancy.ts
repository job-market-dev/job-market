import type { vacancies } from '@job-market/database';
import type { SalarySource, VacancySource } from '@job-market/database/values';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgInsertValue } from 'drizzle-orm/pg-core';

import { vacancyFingerprint } from './fingerprint.ts';
import { salaryMonthUsd } from './salary-month-usd.ts';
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

function searchVectorOf(newVacancy: NewVacancy): SQL {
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

export function vacancyColumnsOf(
  newVacancy: NewVacancy,
  occupationId: string,
  storedUsdRate: number | undefined,
): PgInsertValue<typeof vacancies> {
  const { fields } = newVacancy;
  const monthUsd = salaryMonthUsd(fields.salary, storedUsdRate);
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
    isRemoteFromAnywhere: newVacancy.places.isRemoteFromAnywhere,
    locations: [...newVacancy.places.raws],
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
    searchVector: searchVectorOf(newVacancy),
  };
}
