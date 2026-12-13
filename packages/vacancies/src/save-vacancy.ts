import { Db, vacancies } from '@job-market/database';
import type { SalarySource, VacancySource } from '@job-market/database/values';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

import { latestUsdRate } from './currency-rates.ts';
import { vacancyFingerprint } from './fingerprint.ts';
import { resolveOccupation } from './occupation-catalog.ts';
import { salaryMonthUsd } from './salary-month-usd.ts';
import type { VacancyFields } from './vacancy-fields.ts';
import { replaceVacancyLocations } from './vacancy-places.ts';
import type { LocatedPlaces } from './vacancy-places.ts';

export type VacancyDraft = {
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

function searchVectorOf(draft: VacancyDraft): SQL {
  const { fields } = draft;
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
      weightedText(draft.sourceDescription, 'D'),
    ],
    sql` || `,
  );
}

export const saveVacancy = Effect.fn('saveVacancy')(function* (
  draft: VacancyDraft,
) {
  const db = yield* Db;
  const { fields } = draft;
  const occupationId = yield* resolveOccupation(fields.occupationId);
  const currency = fields.salary?.currency ?? null;
  const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
  const storedUsdRate =
    currency === null || currency === 'USD'
      ? undefined
      : yield* latestUsdRate(currency, today);
  const monthUsd = salaryMonthUsd(fields.salary, storedUsdRate);
  const [row] = yield* db
    .insert(vacancies)
    .values({
      source: draft.source,
      sourceUrl: draft.sourceUrl,
      sourceName: draft.sourceName,
      postedAt: draft.postedAt,
      expiresAt: draft.expiresAt,
      companyId: draft.companyId,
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
      isRemoteFromAnywhere: draft.places.isRemoteFromAnywhere,
      locations: [...draft.places.raws],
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
      salarySource: draft.salarySource,
      equity: fields.equity,
      languages: fields.languages,
      relocation: fields.relocation,
      visaSponsorship: fields.visaSponsorship,
      apply: fields.apply,
      summary: fields.summary,
      responsibilities: [...fields.responsibilities],
      requirements: [...fields.requirements],
      benefits: [...fields.benefits],
      searchVector: searchVectorOf(draft),
    })
    .returning({ id: vacancies.id });
  if (row === undefined)
    return yield* Effect.die('INSERT вакансии не вернул строку');
  yield* replaceVacancyLocations(row.id, draft.places.locations);
  return row.id;
});
