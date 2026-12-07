import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import {
  Db,
  companies,
  publications,
  sources,
  vacancies,
  vacancyLocations,
} from '@job-market/db';
import type { NewVacancyLocationRow, NewVacancyRow } from '@job-market/db';
import { eq, like } from 'drizzle-orm';
import { Effect, ManagedRuntime } from 'effect';

import { EMPTY_FILTERS, parseFilters } from './filters.ts';
import type { VacancyFilters } from './filters.ts';
import { getVacancy } from './get-vacancy.ts';
import { searchVacancies } from './search-vacancies.ts';
import type { VacancySearchResult } from './search-vacancies.ts';

const runtime = ManagedRuntime.make(Db.layer);

function onDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return runtime.runPromise(effect);
}

const KEY = 'search-vacancies-test';

type PlaceToSave = Omit<NewVacancyLocationRow, 'vacancyId' | 'position'>;

type RoleToSave = Omit<
  NewVacancyRow,
  'publicationId' | 'position' | 'companyId'
> & {
  readonly places: readonly PlaceToSave[];
  readonly companyName?: string;
};

const BERLIN_OFFICE: PlaceToSave = {
  role: 'office',
  resolution: 'resolved',
  cityId: 2_950_159,
  countryCode: 'DE',
  raw: 'Berlin',
};
const HIRING_EU: PlaceToSave = {
  role: 'hiring',
  resolution: 'resolved',
  regionCode: 'eu',
  raw: 'EU',
};
const HIRING_US: PlaceToSave = {
  role: 'hiring',
  resolution: 'resolved',
  countryCode: 'US',
  raw: 'USA',
};

function role(title: string, fields: Partial<RoleToSave> = {}): RoleToSave {
  const places = fields.places ?? [];
  return {
    schemaVersion: 2,
    title,
    hiringParty: 'employer',
    occupationId: 'root',
    isRemoteFromAnywhere: false,
    apply: { urls: [], emails: [], directMessage: true },
    summary: 'Делать продукт.',
    ...fields,
    places,
    locations: places.map((place) => place.raw),
  };
}

async function run(
  filters: Partial<VacancyFilters>,
): Promise<VacancySearchResult> {
  return onDb(searchVacancies({ ...EMPTY_FILTERS, ...filters }, 1000));
}

async function search(filters: Partial<VacancyFilters>): Promise<string[]> {
  const { items } = await run(filters);
  return items
    .filter((item) => item.publicationUrl.includes(KEY))
    .map((item) => item.title);
}

const companyIdOf = Effect.fn('companyIdOf')(function* (name: string) {
  const db = yield* Db;
  const [row] = yield* db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.name, name));
  if (row !== undefined) return row.id;
  const [created] = yield* db
    .insert(companies)
    .values({ name })
    .returning({ id: companies.id });
  assert.ok(created !== undefined);
  return created.id;
});

const save = Effect.fn('save')(function* (
  publicationId: string,
  roles: readonly RoleToSave[],
) {
  const db = yield* Db;
  for (const [
    position,
    { places, companyName, ...fields },
  ] of roles.entries()) {
    const companyId =
      companyName === undefined ? null : yield* companyIdOf(companyName);
    const [vacancy] = yield* db
      .insert(vacancies)
      .values({ ...fields, publicationId, position, companyId })
      .returning({ id: vacancies.id });
    assert.ok(vacancy !== undefined);
    if (places.length === 0) continue;
    yield* db
      .insert(vacancyLocations)
      .values(
        places.map((place, index) =>
          Object.assign({ vacancyId: vacancy.id, position: index }, place),
        ),
      );
  }
});

const removeTestRows = Effect.fn('removeTestRows')(function* () {
  const db = yield* Db;
  yield* db
    .delete(publications)
    .where(like(publications.externalId, `${KEY}/%`));
  yield* db.delete(sources).where(eq(sources.key, KEY));
  yield* db.delete(companies).where(like(companies.name, `%${KEY}%`));
});

const insertPublication = Effect.fn('insertPublication')(function* (
  sourceId: string,
  n: number,
  postedAt: string,
) {
  const db = yield* Db;
  const [publication] = yield* db
    .insert(publications)
    .values({
      sourceId,
      connector: 'open-telegram',
      externalId: `${KEY}/${String(n)}`,
      url: `https://t.me/${KEY}/${String(n)}`,
      content: 'Ищем',
      postedAt: new Date(postedAt),
      contentHash: `hash-${String(n)}`,
      status: 'vacancy',
    })
    .returning({ id: publications.id });
  assert.ok(publication !== undefined);
  return publication.id;
});

const seed = Effect.fn('seed')(function* () {
  yield* removeTestRows();
  const db = yield* Db;
  const [source] = yield* db
    .insert(sources)
    .values({
      connector: 'open-telegram',
      key: KEY,
      platform: 'geekjobs',
      name: KEY,
    })
    .returning({ id: sources.id });
  assert.ok(source !== undefined);
  const older = yield* insertPublication(
    source.id,
    1,
    '2026-11-18T10:00:00.000Z',
  );
  const newer = yield* insertPublication(
    source.id,
    2,
    '2026-11-19T10:00:00.000Z',
  );
  yield* save(older, [
    role('Ведущий разработчик', {
      occupationId: 'backend',
      company: `Ромашка ${KEY}`,
      companyName: `Ромашка ${KEY}`,
      skills: ['Go', 'PostgreSQL'],
      experienceYearsMin: 5,
      salaryMin: 50_000,
      salaryMax: 60_000,
      salaryCurrency: 'EUR',
      places: [BERLIN_OFFICE, HIRING_US],
      summary: 'Команда платёжных сервисов, писать бэкенд.',
    }),
  ]);
  yield* save(newer, [
    role('Senior Frontend Developer', {
      occupationId: 'frontend',
      company: `Acme ${KEY}`,
      companyName: `Acme ${KEY}`,
      skills: ['TypeScript'],
      niceSkills: ['React'],
      experienceYearsMin: 3,
      salaryMin: 80_000,
      salaryMax: 95_000,
      salaryCurrency: 'EUR',
      places: [HIRING_EU],
      summary: 'Делать интерфейс для разработчиков.',
    }),
    role('QA Engineer', {
      occupationId: 'qa',
      skills: ['Playwright'],
      salaryMin: 100_000,
      salaryCurrency: 'USD',
      places: [BERLIN_OFFICE],
      summary: 'Тестировать React.',
    }),
    role('Support', { isRemoteFromAnywhere: true }),
  ]);
});

describe('searchVacancies', () => {
  before(async () => {
    await onDb(seed());
  });

  after(async () => {
    await onDb(removeTestRows());
    await runtime.dispose();
  });

  test('without filters returns all vacancies, newest publications first', async () => {
    assert.deepEqual(await search({}), [
      'Senior Frontend Developer',
      'QA Engineer',
      'Support',
      'Ведущий разработчик',
    ]);
  });

  test('ranks a match in skills above a match in summary', async () => {
    assert.deepEqual(await search({ q: 'react' }), [
      'Senior Frontend Developer',
      'QA Engineer',
    ]);
  });

  test('an occupation includes its subtree, root only itself', async () => {
    assert.deepEqual(await search({ occupations: ['engineering'] }), [
      'Senior Frontend Developer',
      'Ведущий разработчик',
    ]);
    assert.deepEqual(await search({ occupations: ['root'] }), ['Support']);
  });

  test('work from a country: hiring region covers it, anywhere, office without hiring places', async () => {
    assert.deepEqual(await search({ place: { kind: 'country', code: 'DE' } }), [
      'Senior Frontend Developer',
      'QA Engineer',
      'Support',
    ]);
  });

  test('office in a region matches offices in its countries', async () => {
    assert.deepEqual(
      await search({
        place: { kind: 'region', code: 'eu' },
        placeMode: 'office',
      }),
      ['QA Engineer', 'Ведущий разработчик'],
    );
  });

  test('work from a city: its country and covering regions count', async () => {
    assert.deepEqual(await search({ place: { kind: 'city', id: 2_867_714 } }), [
      'Senior Frontend Developer',
      'Support',
    ]);
  });

  test('experience keeps vacancies that ask for no more years or name none', async () => {
    assert.deepEqual(await search({ experienceYears: 3 }), [
      'Senior Frontend Developer',
      'QA Engineer',
      'Support',
    ]);
  });

  test('skills match required and nice skills regardless of case', async () => {
    assert.deepEqual(await search({ skills: ['react', 'typescript'] }), [
      'Senior Frontend Developer',
    ]);
    assert.deepEqual(await search({ skills: ['react', 'go'] }), []);
  });

  test('salary from compares with the top of the range in the chosen currency', async () => {
    assert.deepEqual(
      await search({ salaryFrom: 90_000, salaryCurrency: 'EUR' }),
      ['Senior Frontend Developer'],
    );
  });

  test('a company filter keeps only its vacancies and works with the query', async () => {
    const companyId = await onDb(companyIdOf(`Acme ${KEY}`));
    const result = await run({ companyId });
    assert.deepEqual(result.company, { id: companyId, name: `Acme ${KEY}` });
    assert.deepEqual(
      result.items.map((item) => item.title),
      ['Senior Frontend Developer'],
    );
    assert.deepEqual(await search({ companyId, q: 'react' }), [
      'Senior Frontend Developer',
    ]);
    assert.deepEqual(await search({ companyId, q: 'playwright' }), []);
  });

  test('a missing or malformed company gives no vacancies and no company', async () => {
    const empty = { items: [], total: 0, company: null };
    assert.deepEqual(
      await run({ companyId: '00000000-0000-4000-8000-000000000000' }),
      empty,
    );
    assert.deepEqual(await run({ companyId: 'not-a-uuid' }), empty);
  });

  test('a vacancy without a company has no company name', async () => {
    const { items } = await run({ q: 'playwright' });
    const qa = items.find((item) => item.title === 'QA Engineer');
    assert.ok(qa !== undefined);
    assert.equal(qa.companyId, null);
    assert.equal(qa.companyName, null);
  });

  test('getVacancy returns the vacancy with the other roles of its publication', async () => {
    const { items } = await run({ q: 'frontend' });
    const frontend = items.find(
      (item) =>
        item.title === 'Senior Frontend Developer' &&
        item.publicationUrl.includes(KEY),
    );
    assert.ok(frontend !== undefined);
    const vacancy = await onDb(getVacancy(frontend.id));
    assert.ok(vacancy !== null, 'vacancy not loaded');
    assert.equal(vacancy.occupation, 'IT › Разработка › Frontend');
    assert.deepEqual(
      vacancy.siblings.map((sibling) => sibling.title),
      ['QA Engineer', 'Support'],
    );
  });

  test('getVacancy returns null for an unknown or malformed id', async () => {
    assert.equal(
      await onDb(getVacancy('00000000-0000-0000-0000-000000000000')),
      null,
    );
    assert.equal(await onDb(getVacancy('not-a-uuid')), null);
  });
});

describe('parseFilters', () => {
  test('drops unknown values instead of failing', () => {
    const filters = parseFilters({
      seniority: 'senior,wizard',
      workplace: ['remote', 'moon'],
      place: 'city:abc',
      experience: '99',
      page: '-2',
      salaryCurrency: 'eur',
      language: 'EN,english',
    });
    assert.deepEqual(filters.seniorities, ['senior']);
    assert.deepEqual(filters.workplaces, ['remote']);
    assert.equal(filters.place, null);
    assert.equal(filters.experienceYears, null);
    assert.equal(filters.page, 1);
    assert.equal(filters.salaryCurrency, 'EUR');
    assert.deepEqual(filters.languages, ['en']);
  });
});
