import type * as database from '@job-market/database';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import type { NewVacancy } from '../types.ts';
import { vacancyFingerprint } from './fingerprint.ts';
import type { LocatedPlaces } from './places.ts';
import type { SalaryMonthUsd } from './salary.ts';
import { searchTerms } from './search-terms.ts';

type SearchWeight = 'A' | 'B' | 'C' | 'D';

export type SearchedVacancy = Pick<
  NewVacancy['fields'],
  | 'title'
  | 'company'
  | 'summary'
  | 'responsibilities'
  | 'requirements'
  | 'benefits'
> & {
  readonly skills: readonly string[];
  readonly sourceDescription: string;
};

function weightedText(text: string, weight: SearchWeight): SQL {
  const terms = searchTerms(text, 'text');
  return sql`setweight(to_tsvector('russian'::regconfig, ${terms}::text) || to_tsvector('english'::regconfig, ${terms}::text), ${sql.raw(`'${weight}'`)})`;
}

export function searchVectorOf(searched: SearchedVacancy): SQL {
  const described = [
    searched.summary,
    ...searched.responsibilities,
    ...searched.requirements,
    ...searched.benefits,
  ].join('\n');
  return sql.join(
    [
      weightedText(searched.title, 'A'),
      weightedText(searched.company ?? '', 'B'),
      weightedText(searched.skills.join('\n'), 'B'),
      weightedText(described, 'C'),
      weightedText(searched.sourceDescription, 'D'),
    ],
    sql` || `,
  );
}

export function searchedVacancyOf(newVacancy: NewVacancy): SearchedVacancy {
  const { fields } = newVacancy;
  return {
    ...fields,
    skills: fields.skills.map((skill) => skill.raw),
    sourceDescription: newVacancy.sourceDescription,
  };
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
