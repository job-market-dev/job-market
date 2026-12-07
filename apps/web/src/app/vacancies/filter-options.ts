import {
  Db,
  companies,
  geoCities,
  platforms,
  vacancies,
  vacancyLocations,
} from '@job-market/db';
import {
  COUNTRY_CODES,
  REGIONS,
  formatPlace,
  isCountryCode,
  placeKey,
} from '@job-market/geo';
import { isNotNull, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { loadOccupationTree } from './occupation-tree.ts';
import type { OccupationNode } from './occupation-tree.ts';

export type Option = { readonly value: string; readonly label: string };

export type OptionGroup = {
  readonly group: string;
  readonly items: readonly Option[];
};

export type FilterOptions = {
  readonly occupations: readonly OccupationNode[];
  readonly places: readonly OptionGroup[];
  readonly skills: readonly Option[];
  readonly languages: readonly Option[];
  readonly currencies: readonly Option[];
  readonly companies: readonly Option[];
  readonly platforms: readonly Option[];
};

const SKILLS_LIMIT = 500;

const languageNames = new Intl.DisplayNames(['ru'], {
  type: 'language',
  fallback: 'code',
});

const byLabel = (a: Option, b: Option): number =>
  a.label.localeCompare(b.label, 'ru');

const loadSkills = Effect.fn('loadSkills')(function* () {
  const db = yield* Db;
  const rows = yield* db.execute<{ name: string }>(
    sql`
    select mode() within group (order by skill.name) as name
    from ${vacancies}, unnest(${vacancies.skills} || ${vacancies.niceSkills}) as skill(name)
    group by lower(skill.name)
    order by count(*) desc, lower(skill.name)
    limit ${SKILLS_LIMIT}`,
    'objects',
  );
  return rows.map((row): Option => ({ value: row.name, label: row.name }));
});

const loadLanguages = Effect.fn('loadLanguages')(function* () {
  const db = yield* Db;
  const rows = yield* db.execute<{ code: string }>(
    sql`
    select distinct lower(language ->> 'code') as code
    from ${vacancies}, jsonb_array_elements(${vacancies.languages}) as language
    where language ->> 'code' is not null`,
    'objects',
  );
  return rows
    .map((row): Option => ({
      value: row.code,
      label: `${languageNames.of(row.code) ?? row.code} (${row.code})`,
    }))
    .toSorted(byLabel);
});

const loadCompanies = Effect.fn('loadCompanies')(function* () {
  const db = yield* Db;
  const rows = yield* db
    .selectDistinct({ value: companies.id, label: companies.name })
    .from(companies)
    .innerJoin(vacancies, sql`${vacancies.companyId} = ${companies.id}`);
  return rows.toSorted(byLabel);
});

const loadCurrencies = Effect.fn('loadCurrencies')(function* () {
  const db = yield* Db;
  const rows = yield* db
    .selectDistinct({ currency: vacancies.salaryCurrency })
    .from(vacancies)
    .where(isNotNull(vacancies.salaryCurrency));
  return rows
    .flatMap((row) =>
      row.currency === null ? [] : [row.currency.toUpperCase()],
    )
    .toSorted()
    .map((currency): Option => ({ value: currency, label: currency }));
});

const loadCities = Effect.fn('loadCities')(function* () {
  const db = yield* Db;
  const rows = yield* db
    .selectDistinct({
      id: geoCities.id,
      countryCode: geoCities.countryCode,
      name: geoCities.name,
      nameRu: geoCities.nameRu,
      nameEn: geoCities.nameEn,
    })
    .from(vacancyLocations)
    .innerJoin(geoCities, sql`${geoCities.id} = ${vacancyLocations.cityId}`);
  return rows
    .flatMap((city) =>
      isCountryCode(city.countryCode)
        ? [
            {
              value: placeKey({ kind: 'city', id: city.id }),
              label: formatPlace(
                { kind: 'city', id: city.id, countryCode: city.countryCode },
                'ru',
                city,
              ),
            },
          ]
        : [],
    )
    .toSorted(byLabel);
});

function placeGroups(cities: readonly Option[]): OptionGroup[] {
  return [
    {
      group: 'Регионы',
      items: REGIONS.map((region) => ({
        value: placeKey({ kind: 'region', code: region.code }),
        label: region.nameRu,
      })).toSorted(byLabel),
    },
    {
      group: 'Страны',
      items: COUNTRY_CODES.map((code) => ({
        value: placeKey({ kind: 'country', code }),
        label: formatPlace({ kind: 'country', code }, 'ru'),
      })).toSorted(byLabel),
    },
    ...(cities.length === 0 ? [] : [{ group: 'Города', items: cities }]),
  ];
}

export const loadFilterOptions = Effect.fn('loadFilterOptions')(function* () {
  const db = yield* Db;
  const [
    tree,
    cities,
    skills,
    languages,
    currencies,
    companyOptions,
    platformRows,
  ] = yield* Effect.all(
    [
      loadOccupationTree(),
      loadCities(),
      loadSkills(),
      loadLanguages(),
      loadCurrencies(),
      loadCompanies(),
      db.select({ value: platforms.id, label: platforms.name }).from(platforms),
    ],
    { concurrency: 'unbounded' },
  );
  const options: FilterOptions = {
    occupations: tree.nodes,
    places: placeGroups(cities),
    skills,
    languages,
    currencies,
    companies: companyOptions,
    platforms: platformRows.toSorted(byLabel),
  };
  return options;
});
