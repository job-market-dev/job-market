import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { MIGRATIONS_FOLDER } from '@job-market/database/migrate';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { COUNTRY_CODES } from '../src/generated/countries.ts';
import {
  inRolledBackTransaction,
  readOnTestDb,
  runMigration,
} from './db.test-utils.ts';
import type { Transaction } from './db.test-utils.ts';
import type { CityRecord, CountryRecord, GeonamesData } from './geonames.ts';
import { buildGeonamesSql } from './sql.ts';

const BERLIN = 2_950_159;
const MUNICH = 2_867_714;

type Counts = {
  readonly countries: number;
  readonly cities: number;
  readonly archived: number;
  readonly aliases: number;
};

function counts(tx: Transaction) {
  return tx
    .execute<Counts>(
      `SELECT
    (SELECT count(*)::int FROM geo_countries) AS countries,
    (SELECT count(*)::int FROM geo_cities) AS cities,
    (SELECT count(*)::int FROM geo_cities WHERE archived_at IS NOT NULL) AS archived,
    (SELECT count(*)::int FROM geo_aliases) AS aliases`,
      'objects',
    )
    .pipe(Effect.map((rows): Counts | undefined => rows.at(0)));
}

function geonamesMigration(): string {
  const folders = readdirSync(MIGRATIONS_FOLDER).filter((folder) =>
    folder.endsWith('_geo_geonames'),
  );
  const last = folders.toSorted((a, b) => a.localeCompare(b)).at(-1);
  assert.ok(last !== undefined, 'no geo_geonames migration');
  return readFileSync(`${MIGRATIONS_FOLDER}/${last}/migration.sql`, 'utf8');
}

const germanySnapshot = Effect.fn('germanySnapshot')(function* (
  tx: Transaction,
  cityIds: readonly number[],
) {
  const countries = yield* tx.execute<CountryRecord>(
    `SELECT code, iso3, geoname_id AS "geonameId", continent, name_en AS "nameEn",
      name_ru AS "nameRu", population::float8 AS population FROM geo_countries WHERE code = 'DE'`,
    'objects',
  );
  const cities = yield* tx.execute<CityRecord>(
    sql`SELECT id, country_code AS "countryCode", admin1_code AS "admin1Code", name,
      name_en AS "nameEn", name_ru AS "nameRu", lat, lng, population, timezone
      FROM geo_cities WHERE id IN ${cityIds}`,
    'objects',
  );
  const snapshot: GeonamesData = {
    countries,
    cities,
    aliases: [],
    droppedCities: 0,
  };
  return snapshot;
});

function archivedAt(tx: Transaction, id: number) {
  return tx
    .execute<{ archived_at: Date | null }>(
      sql`SELECT archived_at FROM geo_cities WHERE id = ${id}`,
      'objects',
    )
    .pipe(Effect.map((rows) => rows.at(0)?.archived_at));
}

describe('geo data', () => {
  test('the migration loaded all countries and cities', async () => {
    await inRolledBackTransaction((tx) =>
      Effect.gen(function* () {
        const result = yield* counts(tx);
        assert.ok(result !== undefined);
        assert.equal(result.countries, 250);
        assert.ok(result.cities >= 31_000, `cities: ${String(result.cities)}`);
      }),
    );
  });

  test('country codes in the database match COUNTRY_CODES', async () => {
    const rows = await readOnTestDb((db) =>
      db.execute<{ code: string }>(
        'SELECT code FROM geo_countries ORDER BY code',
        'objects',
      ),
    );
    assert.deepEqual(
      rows.map((row) => row.code),
      [...COUNTRY_CODES].toSorted((a, b) => a.localeCompare(b)),
    );
  });

  test('applying the migration again changes nothing', async () => {
    await inRolledBackTransaction((tx) =>
      Effect.gen(function* () {
        const before = yield* counts(tx);
        yield* runMigration(tx, geonamesMigration());
        assert.deepEqual(yield* counts(tx), before);
      }),
    );
  });

  test('a city missing from a snapshot is archived and restored when it returns', async () => {
    await inRolledBackTransaction((tx) =>
      Effect.gen(function* () {
        yield* tx.execute(
          `INSERT INTO geo_aliases (normalized, alias, lang, source, country_code)
          VALUES ('фрг вручную', 'ФРГ вручную', 'ru', 'manual', 'DE')`,
        );

        yield* runMigration(
          tx,
          buildGeonamesSql(yield* germanySnapshot(tx, [BERLIN])),
        );
        assert.ok((yield* archivedAt(tx, MUNICH)) instanceof Date);
        assert.equal(yield* archivedAt(tx, BERLIN), null);

        yield* runMigration(
          tx,
          buildGeonamesSql(yield* germanySnapshot(tx, [BERLIN, MUNICH])),
        );
        assert.equal(yield* archivedAt(tx, MUNICH), null);

        const manual = yield* tx.execute(
          "SELECT 1 FROM geo_aliases WHERE source = 'manual' AND normalized = 'фрг вручную'",
          'objects',
        );
        assert.equal(manual.length, 1);
      }),
    );
  });
});
