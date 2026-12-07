import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import {
  companies,
  Db,
  publications,
  vacancies,
  vacancyDuplicates,
  vacancyLocations,
} from '@job-market/db';
import { asc, eq, getColumns, inArray } from 'drizzle-orm';
import { Effect, Exit } from 'effect';

import {
  addSource,
  extractedRole,
  onTestDb,
  removeRows,
} from './fixtures.test-utils.ts';
import { makeVacancyWriter } from './save-vacancies.ts';
import type { SaveSummary, VacancyToSave } from './save-vacancies.ts';
import type { LocatedPlace } from './vacancy-places.ts';

const saveVacancies = (
  publicationId: string,
  roles: readonly VacancyToSave[],
) => Effect.flatMap(makeVacancyWriter, (write) => write(publicationId, roles));

const PREFIX = 'test_connectors_save_vacancies_';
const ACME = `${PREFIX}Acme`;
const GLOBEX = `${PREFIX}Globex`;
const POSTED_AT = new Date('2026-11-20T10:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const EU: LocatedPlace = {
  role: 'hiring',
  resolution: 'resolved',
  regionCode: 'eu',
  raw: 'EU',
};
const BERLIN: LocatedPlace = {
  role: 'office',
  resolution: 'resolved',
  cityId: 2_950_159,
  countryCode: 'DE',
  raw: 'Berlin, Germany',
};
const GERMANY: LocatedPlace = {
  role: 'hiring',
  resolution: 'resolved',
  countryCode: 'DE',
  raw: 'Germany',
};
const FRANCE: LocatedPlace = {
  role: 'hiring',
  resolution: 'resolved',
  countryCode: 'FR',
  raw: 'France',
};

const { searchVector: _searchVector, ...vacancyColumns } =
  getColumns(vacancies);

let sourceId = '';

function role(
  title: string,
  overrides: Partial<VacancyToSave> = {},
): VacancyToSave {
  const { places: _words, ...fields } = extractedRole({
    title,
    company: ACME,
    seniority: null,
    workplace: null,
  });
  const places = overrides.places ?? [];
  return {
    ...fields,
    isRemoteFromAnywhere: false,
    locations: places.map((place) => place.raw),
    places,
    ...overrides,
  };
}

async function addPublication(number: number, daysLater = 0): Promise<string> {
  const [publication] = await onTestDb((db) =>
    db
      .insert(publications)
      .values({
        sourceId,
        connector: 'open-telegram',
        externalId: `${PREFIX}acme/${String(number)}`,
        url: `https://t.me/${PREFIX}acme/${String(number)}`,
        content: 'Ищем фронтендера',
        postedAt: new Date(POSTED_AT.getTime() + daysLater * DAY_MS),
        contentHash: `${PREFIX}${String(number)}`,
        status: 'pending',
      })
      .returning({ id: publications.id }),
  );
  assert.ok(publication !== undefined);
  return publication.id;
}

async function save(
  publicationId: string,
  roles: readonly VacancyToSave[],
): Promise<SaveSummary> {
  return onTestDb(() => saveVacancies(publicationId, roles));
}

async function titlesOf(publicationId: string): Promise<string[]> {
  const rows = await onTestDb((db) =>
    db
      .select({ position: vacancies.position, title: vacancies.title })
      .from(vacancies)
      .where(eq(vacancies.publicationId, publicationId))
      .orderBy(asc(vacancies.position)),
  );
  return rows.map((row) => `${String(row.position)} ${row.title}`);
}

async function savedVacancies(publicationId: string) {
  return onTestDb((db) =>
    db
      .select(vacancyColumns)
      .from(vacancies)
      .where(eq(vacancies.publicationId, publicationId))
      .orderBy(asc(vacancies.position)),
  );
}

async function savedPlaces(vacancyIds: readonly string[]): Promise<string[]> {
  const rows = await onTestDb((db) =>
    db
      .select({
        position: vacancyLocations.position,
        raw: vacancyLocations.raw,
      })
      .from(vacancyLocations)
      .where(inArray(vacancyLocations.vacancyId, [...vacancyIds]))
      .orderBy(asc(vacancyLocations.position)),
  );
  return rows.map((row) => `${String(row.position)} ${row.raw}`);
}

async function companyNamesOf(publicationId: string) {
  const rows = await onTestDb((db) =>
    db
      .select({ name: companies.name })
      .from(vacancies)
      .leftJoin(companies, eq(companies.id, vacancies.companyId))
      .where(eq(vacancies.publicationId, publicationId))
      .orderBy(asc(vacancies.position)),
  );
  return rows.map((row) => row.name);
}

async function duplicatesOf(publicationId: string) {
  return onTestDb((db) =>
    db
      .select({
        originalId: vacancyDuplicates.originalId,
        title: vacancyDuplicates.title,
      })
      .from(vacancyDuplicates)
      .where(eq(vacancyDuplicates.publicationId, publicationId))
      .orderBy(asc(vacancyDuplicates.title)),
  );
}

function saveAndHold(publicationId: string, written: VacancyToSave) {
  return Db.use((db) =>
    db.transaction(
      Effect.fnUntraced(function* () {
        const summary = yield* saveVacancies(publicationId, [written]);
        yield* Effect.sleep('300 millis');
        return summary;
      }),
    ),
  );
}

before(async () => {
  await removeRows(PREFIX);
});

beforeEach(async () => {
  await removeRows(PREFIX);
  sourceId = await addSource(PREFIX, { connector: 'open-telegram' });
});

after(async () => {
  await removeRows(PREFIX);
});

describe('saveVacancies', () => {
  test('a second write with fewer roles overwrites the first by position and removes the extra vacancy', async () => {
    const publicationId = await addPublication(1);
    await save(publicationId, [role('Frontend'), role('QA')]);
    const [first] = await savedVacancies(publicationId);

    await save(publicationId, [role('Senior Frontend')]);

    const rows = await savedVacancies(publicationId);
    assert.deepEqual(
      rows.map(({ position, title }) => `${String(position)} ${title}`),
      ['0 Senior Frontend'],
    );
    assert.equal(rows[0]?.id, first?.id);
    assert.equal(rows[0]?.schemaVersion, 2);
  });

  test('a second write overwrites the columns of the vacancy with the new role', async () => {
    const publicationId = await addPublication(1);
    await save(publicationId, [
      role('Frontend', { skills: ['React'], summary: 'Старое' }),
    ]);

    await save(publicationId, [role('Frontend', { summary: 'Новое' })]);

    const [row] = await savedVacancies(publicationId);
    assert.ok(row !== undefined);
    assert.equal(row.summary, 'Новое');
    assert.deepEqual(row.skills, []);
  });

  test('places are written in order and copied to locations', async () => {
    const publicationId = await addPublication(1);
    await save(publicationId, [role('Frontend', { places: [EU, BERLIN] })]);

    const [vacancy] = await savedVacancies(publicationId);
    assert.ok(vacancy !== undefined);
    assert.deepEqual(await savedPlaces([vacancy.id]), [
      '0 EU',
      '1 Berlin, Germany',
    ]);
    assert.deepEqual(vacancy.locations, ['EU', 'Berlin, Germany']);
  });

  test('a second write replaces the places of the vacancy', async () => {
    const publicationId = await addPublication(1);
    await save(publicationId, [role('Frontend', { places: [EU, BERLIN] })]);

    await save(publicationId, [role('Frontend', { places: [BERLIN] })]);

    const [vacancy] = await savedVacancies(publicationId);
    assert.ok(vacancy !== undefined);
    assert.deepEqual(await savedPlaces([vacancy.id]), ['0 Berlin, Germany']);
  });

  test('a role without places has no places and empty locations', async () => {
    const publicationId = await addPublication(1);
    await save(publicationId, [role('Frontend')]);

    const [vacancy] = await savedVacancies(publicationId);
    assert.ok(vacancy !== undefined);
    assert.deepEqual(await savedPlaces([vacancy.id]), []);
    assert.deepEqual(vacancy.locations, []);
  });

  test('a role gets the company of its name, a role without keys gets none', async () => {
    const publicationId = await addPublication(1);
    await save(publicationId, [
      role('Frontend'),
      role('QA', { company: null }),
    ]);

    assert.deepEqual(await companyNamesOf(publicationId), [ACME, null]);
  });

  test('a second write of a role matches its company again', async () => {
    const publicationId = await addPublication(1);
    await save(publicationId, [role('Frontend')]);

    await save(publicationId, [role('Frontend', { company: GLOBEX })]);

    assert.deepEqual(await companyNamesOf(publicationId), [GLOBEX]);
    const acme = await onTestDb((db) =>
      db.select().from(companies).where(eq(companies.name, ACME)),
    );
    assert.equal(acme.length, 1);
  });
});

describe('saveVacancies skips duplicates', () => {
  test('a role saved from another publication is not written, the rest are renumbered', async () => {
    const first = await addPublication(1);
    const second = await addPublication(2, 3);
    await save(first, [role('Frontend Developer')]);

    const summary = await save(second, [
      role('🔥 frontend developer'),
      role('QA Engineer'),
    ]);

    assert.deepEqual(summary, { saved: 1, duplicateOf: [first] });
    assert.deepEqual(await titlesOf(second), ['0 QA Engineer']);
    assert.deepEqual(await titlesOf(first), ['0 Frontend Developer']);
  });

  test('a second write of the same publication is not a duplicate of itself', async () => {
    const first = await addPublication(1);
    await save(first, [role('Frontend Developer')]);

    const summary = await save(first, [role('Frontend Developer')]);

    assert.deepEqual(summary, { saved: 1, duplicateOf: [] });
  });

  test('another company, a role without a company and a contradiction are not duplicates', async () => {
    const first = await addPublication(1);
    const second = await addPublication(2);
    await save(first, [
      role('Frontend Developer', { seniority: 'senior' }),
      role('Designer', { company: null }),
      role('Sales Manager', { places: [GERMANY] }),
    ]);

    const summary = await save(second, [
      role('Frontend Developer', { company: GLOBEX }),
      role('Frontend Developer', { seniority: 'junior' }),
      role('Designer', { company: null }),
      role('Sales Manager', { places: [FRANCE] }),
    ]);

    assert.deepEqual(summary, { saved: 4, duplicateOf: [] });
  });

  test('a role in a city of the country of the saved one is a duplicate', async () => {
    const first = await addPublication(1);
    const second = await addPublication(2);
    await save(first, [role('Sales Manager', { places: [GERMANY] })]);

    const summary = await save(second, [
      role('Sales Manager', { places: [BERLIN] }),
    ]);

    assert.deepEqual(summary, { saved: 0, duplicateOf: [first] });
    assert.deepEqual(await titlesOf(second), []);
  });

  test('two transactions writing the same role at once save it once', async () => {
    const first = await addPublication(1);
    const second = await addPublication(2);

    const summaries = await Promise.all(
      [first, second].map(async (publicationId) =>
        onTestDb((db) =>
          db.transaction(() =>
            saveVacancies(publicationId, [role('Frontend Developer')]),
          ),
        ),
      ),
    );

    assert.equal(
      summaries.reduce((total, summary) => total + summary.saved, 0),
      1,
    );
  });

  test('two transactions writing the same role by different keys of one company save it once', async () => {
    const url = 'https://connectors-save-vacancies-acme.com';
    await save(await addPublication(0), [role('Seed', { companyUrl: url })]);
    const first = await addPublication(1);
    const second = await addPublication(2);

    const summaries = await Effect.runPromise(
      Effect.all(
        [
          saveAndHold(first, role('Frontend Developer')),
          Effect.sleep('100 millis').pipe(
            Effect.andThen(
              saveAndHold(
                second,
                role('Frontend Developer', { company: null, companyUrl: url }),
              ),
            ),
          ),
        ],
        { concurrency: 'unbounded' },
      ).pipe(Effect.provide(Db.layer)),
    );

    assert.deepEqual(
      summaries.map((summary) => summary.saved),
      [1, 0],
    );
  });

  test('publications more than 30 days apart are not duplicates, in either order', async () => {
    const early = await addPublication(1);
    const late = await addPublication(2, 31);
    const near = await addPublication(3, 30);
    await save(late, [role('Frontend Developer')]);

    const far = await save(early, [role('Frontend Developer')]);
    const close = await save(near, [role('Frontend Developer')]);

    assert.deepEqual(far, { saved: 1, duplicateOf: [] });
    assert.equal(close.saved, 0);
  });

  test('a skipped duplicate leaves a row, and a second write does not double it', async () => {
    const first = await addPublication(1);
    const second = await addPublication(2);
    await save(first, [role('Frontend-разработчик')]);
    const roles = [
      role('Frontend-разработчик'),
      role('QA Engineer'),
      role('Designer'),
    ];

    await save(second, roles);
    await save(second, roles);

    assert.deepEqual(await titlesOf(second), ['0 QA Engineer', '1 Designer']);
    assert.deepEqual(await duplicatesOf(second), [
      { originalId: first, title: 'Frontend-разработчик' },
    ]);
    assert.deepEqual(await duplicatesOf(first), []);
  });

  test('a publication whose roles are all duplicates leaves a row per role', async () => {
    const first = await addPublication(1);
    const second = await addPublication(2);
    const roles = [
      role('Frontend-разработчик'),
      role('QA Engineer'),
      role('Designer'),
    ];
    await save(first, roles);

    const summary = await save(second, roles);

    assert.equal(summary.saved, 0);
    assert.deepEqual(await duplicatesOf(second), [
      { originalId: first, title: 'Designer' },
      { originalId: first, title: 'Frontend-разработчик' },
      { originalId: first, title: 'QA Engineer' },
    ]);
  });

  test('duplicates are written in the transaction of the caller', async () => {
    const first = await addPublication(1);
    const second = await addPublication(2);
    await save(first, [role('Frontend-разработчик')]);

    const exit = await Effect.runPromiseExit(
      Db.use((db) =>
        db.transaction(() =>
          saveVacancies(second, [role('Frontend-разработчик')]).pipe(
            Effect.andThen(Effect.fail('rollback')),
          ),
        ),
      ).pipe(Effect.provide(Db.layer)),
    );

    assert.ok(Exit.isFailure(exit));
    assert.deepEqual(await duplicatesOf(second), []);
  });
});
