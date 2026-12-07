import {
  Db,
  authors,
  companies,
  geoCities,
  platforms,
  publications,
  sources,
  vacancies,
} from '@job-market/db';
import type {
  EmploymentType,
  Seniority,
  VacancyApply,
  VacancyLanguage,
  Workplace,
} from '@job-market/db/values';
import { isCountryCode } from '@job-market/geo';
import type { Place } from '@job-market/geo';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { Effect } from 'effect';

import { filterConditions, placeCondition } from './conditions.ts';
import type { HiringParty, SalaryPeriod, VacancyFilters } from './filters.ts';
import { loadPlaces } from './load-places.ts';
import type { VacancyPlace } from './load-places.ts';
import { loadOccupationTree } from './occupation-tree.ts';

export const PAGE_SIZE = 20;

export type VacancySearchItem = {
  readonly id: string;
  readonly title: string;
  readonly company: string | null;
  readonly companyUrl: string | null;
  readonly companyId: string | null;
  readonly companyName: string | null;
  readonly hiringParty: HiringParty;
  readonly occupation: string | null;
  readonly suggestedOccupation: string | null;
  readonly seniority: Seniority | null;
  readonly experienceYearsMin: number | null;
  readonly workplace: Workplace | null;
  readonly isRemoteFromAnywhere: boolean;
  readonly locations: readonly string[];
  readonly places: readonly VacancyPlace[];
  readonly employmentTypes: readonly EmploymentType[];
  readonly salaryMin: number | null;
  readonly salaryMax: number | null;
  readonly salaryCurrency: string | null;
  readonly salaryPeriod: SalaryPeriod | null;
  readonly salaryRaw: string | null;
  readonly salaryGross: boolean | null;
  readonly equity: boolean | null;
  readonly skills: readonly string[];
  readonly niceSkills: readonly string[];
  readonly languages: readonly VacancyLanguage[];
  readonly relocation: boolean | null;
  readonly visaSponsorship: boolean | null;
  readonly apply: VacancyApply;
  readonly summary: string;
  readonly responsibilities: readonly string[];
  readonly requirements: readonly string[];
  readonly benefits: readonly string[];
  readonly publicationUrl: string;
  readonly postedAt: string;
  readonly authorName: string | null;
  readonly authorUrl: string | null;
  readonly sourceName: string;
  readonly platformName: string;
};

export type VacancySearchResult = {
  readonly items: readonly VacancySearchItem[];
  readonly total: number;
  readonly company: CompanyFilter | null;
};

export type CompanyFilter = { readonly id: string; readonly name: string };

export const UUID =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu;

const findCompany = Effect.fn('findCompany')(function* (id: string) {
  if (!UUID.test(id)) return null;
  const db = yield* Db;
  const [row] = yield* db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(eq(companies.id, id));
  return row ?? null;
});

export const VACANCY_COLUMNS = {
  id: vacancies.id,
  title: vacancies.title,
  company: vacancies.company,
  companyUrl: vacancies.companyUrl,
  companyId: vacancies.companyId,
  companyName: companies.name,
  hiringParty: vacancies.hiringParty,
  occupationId: vacancies.occupationId,
  suggestedOccupation: vacancies.suggestedOccupation,
  seniority: vacancies.seniority,
  experienceYearsMin: vacancies.experienceYearsMin,
  workplace: vacancies.workplace,
  isRemoteFromAnywhere: vacancies.isRemoteFromAnywhere,
  locations: vacancies.locations,
  employmentTypes: vacancies.employmentTypes,
  salaryMin: vacancies.salaryMin,
  salaryMax: vacancies.salaryMax,
  salaryCurrency: vacancies.salaryCurrency,
  salaryPeriod: vacancies.salaryPeriod,
  salaryRaw: vacancies.salaryRaw,
  salaryGross: vacancies.salaryGross,
  equity: vacancies.equity,
  skills: vacancies.skills,
  niceSkills: vacancies.niceSkills,
  languages: vacancies.languages,
  relocation: vacancies.relocation,
  visaSponsorship: vacancies.visaSponsorship,
  apply: vacancies.apply,
  summary: vacancies.summary,
  responsibilities: vacancies.responsibilities,
  requirements: vacancies.requirements,
  benefits: vacancies.benefits,
  publicationUrl: publications.url,
  postedAt: sql<string>`to_json(${publications.postedAt}) #>> '{}'`,
  authorName: authors.name,
  authorUrl: authors.url,
  sourceName: sources.name,
  platformName: platforms.name,
};

type FilterPlace = Exclude<Place, { kind: 'anywhere' }> | null | undefined;

const resolveFilterPlace = Effect.fn('resolveFilterPlace')(function* (
  place: VacancyFilters['place'],
) {
  if (place === null || place.kind === 'anywhere') return;
  if (place.kind !== 'city') return place;
  const db = yield* Db;
  const [city] = yield* db
    .select({ countryCode: geoCities.countryCode })
    .from(geoCities)
    .where(eq(geoCities.id, place.id));
  if (city === undefined || !isCountryCode(city.countryCode)) return null;
  const resolved: FilterPlace = {
    kind: 'city',
    id: place.id,
    countryCode: city.countryCode,
  };
  return resolved;
});

export const searchVacancies = Effect.fn('searchVacancies')(function* (
  filters: VacancyFilters,
  limit: number = PAGE_SIZE,
) {
  const [tree, place, company] = yield* Effect.all(
    [
      loadOccupationTree(),
      resolveFilterPlace(filters.place),
      filters.companyId === null
        ? Effect.succeed(null)
        : findCompany(filters.companyId),
    ],
    { concurrency: 'unbounded' },
  );
  if (filters.companyId !== null && company === null) {
    const empty: VacancySearchResult = { items: [], total: 0, company };
    return empty;
  }
  const occupationIds = tree.expand(filters.occupations);
  const tsQuery: SQL | null =
    filters.q === ''
      ? null
      : sql`websearch_to_tsquery('russian', ${filters.q})`;

  const db = yield* Db;
  const rows = yield* db
    .select({
      ...VACANCY_COLUMNS,
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(vacancies)
    .innerJoin(publications, eq(vacancies.publicationId, publications.id))
    .innerJoin(sources, eq(publications.sourceId, sources.id))
    .innerJoin(platforms, eq(sources.platform, platforms.id))
    .leftJoin(authors, eq(publications.authorId, authors.id))
    .leftJoin(companies, eq(vacancies.companyId, companies.id))
    .where(
      and(
        filterConditions(
          filters,
          occupationIds.length === 0 ? null : occupationIds,
          tsQuery,
        ),
        place === undefined
          ? undefined
          : place === null
            ? sql`false`
            : placeCondition(place, filters.placeMode),
      ),
    )
    .orderBy(
      ...(tsQuery === null
        ? []
        : [desc(sql`ts_rank(${vacancies.searchVector}, ${tsQuery})`)]),
      desc(publications.postedAt),
      asc(vacancies.position),
    )
    .limit(limit)
    .offset((filters.page - 1) * limit);

  const places = yield* loadPlaces(rows.map(({ id }) => id));
  const result: VacancySearchResult = {
    items: rows.map(({ total: _total, occupationId, ...row }) => ({
      ...row,
      occupation: occupationId === null ? null : tree.path(occupationId),
      places: places.get(row.id) ?? [],
    })),
    total: rows[0]?.total ?? 0,
    company,
  };
  return result;
});
