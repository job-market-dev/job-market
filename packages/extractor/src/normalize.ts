import type { NewVacancyRow } from '@job-market/db';
import { LANGUAGE_LEVELS } from '@job-market/db/values';
import type { LanguageLevel } from '@job-market/db/values';

import { isLeaf } from './occupations.ts';
import type { OccupationNode } from './occupations.ts';
import type { ModelPlace, ModelVacancy } from './vacancy.ts';

type ColumnsOutsideExtraction =
  | 'id'
  | 'publicationId'
  | 'position'
  | 'companyId'
  | 'createdAt'
  | 'updatedAt'
  | 'searchVector'
  | 'locations'
  | 'isRemoteFromAnywhere'
  | 'occupationId';

type ReadonlyArrayOf<T> = T extends readonly (infer Item)[]
  ? readonly Item[]
  : T;

export type ExtractedRole = {
  readonly [
    K in Exclude<keyof NewVacancyRow, ColumnsOutsideExtraction>
  ]-?: ReadonlyArrayOf<Exclude<NewVacancyRow[K], undefined>>;
} & {
  readonly occupationId: string;
  readonly places: readonly ModelPlace[];
};

const MAX_EXPERIENCE_YEARS = 30;

const LIST_MARKER = /^(?:[•·▪◦‣●○■□➤➢→✓✔✅🔹🔸👉*–—-]+|\d{1,2}[.)])\s*/u;

function blankToNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

function normalizePlaces(places: readonly ModelPlace[]): ModelPlace[] {
  const seen = new Set<string>();
  const result: ModelPlace[] = [];
  for (const place of places) {
    const city = blankToNull(place.city);
    const country = blankToNull(place.country);
    const region = blankToNull(place.region);
    const fields = [city, country, region].filter((field) => field !== null);
    if (fields.length === 0) continue;
    const key = [place.role, city, country, region]
      .join('\u0000')
      .toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      role: place.role,
      city,
      country,
      region,
      raw: blankToNull(place.raw) ?? fields.join(', '),
    });
  }
  return result;
}

function uniqueTexts(
  items: readonly string[],
  exclude: readonly string[] = [],
): string[] {
  const seen = new Set(exclude);
  const result: string[] = [];
  for (const item of items) {
    const text = item.trim();
    const key = text.toLowerCase();
    if (text === '' || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

function wholeYearsWithinLimit(years: number | null): number | null {
  if (years === null || !Number.isFinite(years)) return null;
  const whole = Math.floor(years);
  return whole >= 0 && whole <= MAX_EXPERIENCE_YEARS ? whole : null;
}

function levelRank(level: LanguageLevel | null): number {
  return level === null ? -1 : LANGUAGE_LEVELS.indexOf(level);
}

function highestLevelPerLanguage(
  languages: ModelVacancy['languages'],
): ModelVacancy['languages'] {
  const byCode = new Map<string, LanguageLevel | null>();
  for (const language of languages) {
    const code = language.code.trim().toLowerCase();
    if (code === '') continue;
    const known = byCode.get(code);
    if (known === undefined || levelRank(language.level) > levelRank(known)) {
      byCode.set(code, language.level);
    }
  }
  return [...byCode].map(([code, level]) => ({ code, level }));
}

function itemsWithoutListMarkers(items: readonly string[]): string[] {
  return items
    .map((item) => item.trim().replace(LIST_MARKER, '').trim())
    .filter((item) => item !== '');
}

export function toRole(
  tree: readonly OccupationNode[],
  vacancy: ModelVacancy,
): ExtractedRole {
  const { salary, occupation } = vacancy;
  const skills = uniqueTexts(vacancy.skills);
  return {
    schemaVersion: 2,
    title: vacancy.title.trim(),
    company: vacancy.company,
    companyUrl: vacancy.companyUrl,
    hiringParty: vacancy.hiringParty,
    occupationId: occupation,
    suggestedOccupation: isLeaf(tree, occupation)
      ? null
      : blankToNull(vacancy.suggestedOccupation),
    seniority: vacancy.seniority,
    experienceYearsMin: wholeYearsWithinLimit(vacancy.experienceYearsMin),
    workplace: vacancy.workplace,
    employmentTypes: vacancy.employmentTypes,
    salaryMin: salary?.min ?? null,
    salaryMax: salary?.max ?? null,
    salaryCurrency: salary?.currency ?? null,
    salaryPeriod: salary?.period ?? null,
    salaryRaw: salary?.raw ?? null,
    salaryGross: salary?.gross ?? null,
    equity: vacancy.equity,
    skills,
    niceSkills: uniqueTexts(
      vacancy.niceSkills,
      skills.map((skill) => skill.toLowerCase()),
    ),
    languages: highestLevelPerLanguage(vacancy.languages),
    relocation: vacancy.relocation,
    visaSponsorship: vacancy.visaSponsorship,
    apply: vacancy.apply,
    summary: vacancy.summary,
    responsibilities: itemsWithoutListMarkers(vacancy.responsibilities),
    requirements: itemsWithoutListMarkers(vacancy.requirements),
    benefits: itemsWithoutListMarkers(vacancy.benefits),
    places: normalizePlaces(vacancy.places),
  };
}
