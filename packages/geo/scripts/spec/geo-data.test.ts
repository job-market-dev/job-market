import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { COUNTRY_CODES } from '../../src/generated/countries.ts';
import type { CityRecord, CountryRecord, GeonamesData } from '../geonames.ts';
import { buildGeonamesSql } from '../sql.ts';
import {
  geonamesMigration,
  readOnTestDb,
  runInRolledBackTransaction,
  runMigration,
} from './db.test-utils.ts';

const BERLIN = 2_950_159;
const MUNICH = 2_867_714;

type Counts = {
  readonly countries: number;
  readonly cities: number;
  readonly archived: number;
  readonly aliases: number;
};

const counts = Effect.fn('counts')(function* () {
  const db = yield* Db;
  const rows = yield* db.execute<Counts>(
    `SELECT
    (SELECT count(*)::int FROM geo_countries) AS countries,
    (SELECT count(*)::int FROM geo_cities) AS cities,
    (SELECT count(*)::int FROM geo_cities WHERE archived_at IS NOT NULL) AS archived,
    (SELECT count(*)::int FROM geo_aliases) AS aliases`,
    'objects',
  );
  const first: Counts | undefined = rows.at(0);
  return first;
});

const germanySnapshot = Effect.fn('germanySnapshot')(function* (
  cityIds: readonly number[],
) {
  const db = yield* Db;
  const countries = yield* db.execute<CountryRecord>(
    `SELECT code, iso3, geoname_id AS "geonameId", continent, name_en AS "nameEn",
      name_ru AS "nameRu", population::float8 AS population FROM geo_countries WHERE code = 'DE'`,
    'objects',
  );
  const cities = yield* db.execute<CityRecord>(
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

const archivedAt = Effect.fn('archivedAt')(function* (id: number) {
  const db = yield* Db;
  const rows = yield* db.execute<{ archived_at: Date | null }>(
    sql`SELECT archived_at FROM geo_cities WHERE id = ${id}`,
    'objects',
  );
  return rows.at(0)?.archived_at;
});

describe('geo data', () => {
  test('the migration loaded all countries and cities', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const result = yield* counts();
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
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const before = yield* counts();
        yield* runMigration(geonamesMigration());
        assert.deepEqual(yield* counts(), before);
      }),
    );
  });

  test('a city missing from a snapshot is archived and restored when it returns', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const db = yield* Db;
        yield* db.execute(
          `INSERT INTO geo_aliases (normalized, alias, lang, source, country_code)
          VALUES ('фрг вручную', 'ФРГ вручную', 'ru', 'manual', 'DE')`,
        );

        yield* runMigration(buildGeonamesSql(yield* germanySnapshot([BERLIN])));
        assert.ok((yield* archivedAt(MUNICH)) instanceof Date);
        assert.equal(yield* archivedAt(BERLIN), null);

        yield* runMigration(
          buildGeonamesSql(yield* germanySnapshot([BERLIN, MUNICH])),
        );
        assert.equal(yield* archivedAt(MUNICH), null);

        const manual = yield* db.execute(
          "SELECT 1 FROM geo_aliases WHERE source = 'manual' AND normalized = 'фрг вручную'",
          'objects',
        );
        assert.equal(manual.length, 1);
      }),
    );
  });
});
