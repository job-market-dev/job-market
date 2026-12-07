import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { publications, vacancies, vacancyLocations } from '@job-market/db';
import { asc, eq, getColumns, inArray } from 'drizzle-orm';
import { Effect } from 'effect';

import type { ProcessOutcome } from './contract.ts';
import {
  addSource,
  extractedRole,
  onTestDb,
  publicationRow,
  removeRows,
} from './fixtures.test-utils.ts';
import {
  MineOutcomeStore,
  NO_ROLES_NOTE,
  rolesOutcome,
} from './mine-outcome-store.ts';

const PREFIX = 'test_connectors_save_mine_outcome_';
const COMPANY = `${PREFIX}Acme`;

const { searchVector: _searchVector, ...vacancyColumns } =
  getColumns(vacancies);

let sourceId = '';

async function addPublication(number: number): Promise<string> {
  const [publication] = await onTestDb((db) =>
    db
      .insert(publications)
      .values({
        sourceId,
        connector: 'greenhouse',
        externalId: `${PREFIX}acme/${String(number)}`,
        url: `https://job-boards.greenhouse.io/acme/jobs/${String(number)}`,
        content: 'Product Manager и Designer в Acme',
        postedAt: new Date('2026-11-20T12:00:00.000Z'),
        contentHash: `${PREFIX}${String(number)}`,
        status: 'processing',
      })
      .returning({ id: publications.id }),
  );
  assert.ok(publication !== undefined);
  return publication.id;
}

async function stored(publicationId: string, outcome: ProcessOutcome) {
  return onTestDb(() =>
    Effect.flatMap(MineOutcomeStore, (store) =>
      store.save(publicationId, outcome),
    ).pipe(Effect.provide(MineOutcomeStore.layer)),
  );
}

async function vacanciesOf(publicationId: string) {
  return onTestDb((db) =>
    db
      .select(vacancyColumns)
      .from(vacancies)
      .where(eq(vacancies.publicationId, publicationId))
      .orderBy(asc(vacancies.position)),
  );
}

const rolesTitled = (...titles: readonly string[]): ProcessOutcome => ({
  kind: 'vacancy',
  roles: titles.map((title) => extractedRole({ company: COMPANY, title })),
});

before(async () => {
  await removeRows(PREFIX);
});

beforeEach(async () => {
  await removeRows(PREFIX);
  sourceId = await addSource(PREFIX);
});

after(async () => {
  await removeRows(PREFIX);
});

describe('MineOutcomeStore', () => {
  test('writes the roles with places resolved by the reference and marks the publication a vacancy', async () => {
    const publicationId = await addPublication(1);

    const result = await stored(publicationId, {
      kind: 'vacancy',
      roles: [
        extractedRole({
          places: [
            {
              role: 'hiring',
              city: 'Berlin',
              country: 'Germany',
              region: null,
              raw: 'Berlin, Germany',
            },
          ],
        }),
        extractedRole({ title: 'Designer' }),
      ],
    });

    assert.deepEqual(result, { status: 'vacancy', vacancies: 2 });
    const row = await publicationRow(publicationId);
    assert.equal(row.status, 'vacancy');
    assert.ok(row.processedAt !== null);
    const saved = await vacanciesOf(publicationId);
    assert.deepEqual(
      saved.map((vacancy) => [vacancy.title, vacancy.locations]),
      [
        ['Product Manager', ['Berlin, Germany']],
        ['Designer', []],
      ],
    );
    const places = await onTestDb((db) =>
      db
        .select()
        .from(vacancyLocations)
        .where(
          inArray(
            vacancyLocations.vacancyId,
            saved.map((vacancy) => vacancy.id),
          ),
        ),
    );
    assert.deepEqual(
      places.map((place) => [place.vacancyId, place.countryCode]),
      [[saved[0]?.id, 'DE']],
    );
  });

  test('writes trash as not_vacancy with its note and no vacancies', async () => {
    const publicationId = await addPublication(1);

    const result = await stored(publicationId, {
      kind: 'not_vacancy',
      reason: 'trash',
      note: 'Ищет работу',
    });

    assert.deepEqual(result, { status: 'not_vacancy', vacancies: 0 });
    const row = await publicationRow(publicationId);
    assert.equal(row.status, 'not_vacancy');
    assert.equal(row.notVacancyReason, 'trash');
    assert.equal(row.note, 'Ищет работу');
    assert.equal((await vacanciesOf(publicationId)).length, 0);
  });

  test('clears the reason and the note of a previous outcome', async () => {
    const publicationId = await addPublication(1);
    await stored(publicationId, {
      kind: 'not_vacancy',
      reason: 'trash',
      note: 'прошлый итог',
    });

    await stored(publicationId, rolesTitled('Product Manager'));

    const row = await publicationRow(publicationId);
    assert.deepEqual(
      [row.status, row.notVacancyReason, row.note, row.duplicateOfId],
      ['vacancy', null, null, null],
    );
  });

  test('marks a publication whose roles are all saved from another one as its duplicate', async () => {
    const original = await addPublication(1);
    const copy = await addPublication(2);
    await stored(original, rolesTitled('Product Manager', 'Designer'));

    const result = await stored(copy, rolesTitled('Product Manager'));

    assert.deepEqual(result, { status: 'duplicate', vacancies: 0 });
    const row = await publicationRow(copy);
    assert.equal(row.status, 'duplicate');
    assert.equal(row.duplicateOfId, original);
    assert.equal((await vacanciesOf(copy)).length, 0);
  });

  test('marks a publication with only some roles saved from another one as a vacancy', async () => {
    const original = await addPublication(1);
    const copy = await addPublication(2);
    await stored(original, rolesTitled('Product Manager'));

    const result = await stored(copy, rolesTitled('Product Manager', 'QA'));

    assert.deepEqual(result, { status: 'vacancy', vacancies: 1 });
    const row = await publicationRow(copy);
    assert.equal(row.duplicateOfId, null);
  });
});

describe('rolesOutcome', () => {
  test('roles of the extractor are a vacancy', () => {
    const role = extractedRole();

    assert.deepEqual(rolesOutcome([role]), { kind: 'vacancy', roles: [role] });
  });

  test('no roles is trash with the note of the extractor', () => {
    assert.deepEqual(rolesOutcome([]), {
      kind: 'not_vacancy',
      reason: 'trash',
      note: NO_ROLES_NOTE,
    });
  });
});
