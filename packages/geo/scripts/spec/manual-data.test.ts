import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { COUNTRY_CODES } from '../../src/generated/countries.ts';
import { REGIONS } from '../../src/regions.ts';
import { MANUAL_ALIASES } from '../manual-aliases.ts';
import { buildManualSql } from '../manual.ts';
import {
  readOnTestDb,
  runInRolledBackTransaction,
  runMigration,
} from './db.test-utils.ts';

const geonamesAliasCount = Effect.fn('geonamesAliasCount')(function* () {
  const db = yield* Db;
  const rows = yield* db.execute<{ n: number }>(
    "SELECT count(*)::int AS n FROM geo_aliases WHERE source = 'geonames'",
    'objects',
  );
  return rows.at(0)?.n;
});

const placesOf = Effect.fn('placesOf')(function* (
  normalized: string,
  source: string,
) {
  const db = yield* Db;
  const rows = yield* db.execute<{ place: string }>(
    sql`SELECT coalesce('country:' || country_code, 'region:' || region_code, 'city:' || city_id)
    AS place FROM geo_aliases WHERE normalized = ${normalized} AND source = ${source} ORDER BY place`,
    'objects',
  );
  return rows.map((row) => row.place);
});

const regionArchivedAt = Effect.fn('regionArchivedAt')(function* (
  code: string,
) {
  const db = yield* Db;
  const rows = yield* db.execute<{ archived_at: Date | null }>(
    sql`SELECT archived_at FROM geo_regions WHERE code = ${code}`,
    'objects',
  );
  return rows.at(0)?.archived_at;
});

describe('manual geo data', () => {
  test('regions and their countries in the database match regions.ts', async () => {
    const rows = await readOnTestDb((db) =>
      db.execute<{ code: string; countries: string[] }>(
        `SELECT r.code, array_agg(rc.country_code::text ORDER BY rc.country_code) AS countries
        FROM geo_regions r JOIN geo_region_countries rc ON rc.region_code = r.code
        WHERE r.archived_at IS NULL GROUP BY r.code ORDER BY r.code`,
        'objects',
      ),
    );
    const expected = REGIONS.map((region) => ({
      code: region.code,
      countries: [...region.countries].toSorted((a, b) => a.localeCompare(b)),
    })).toSorted((a, b) => a.code.localeCompare(b.code));
    assert.deepEqual(rows, expected);
  });

  test('manual aliases lead to their places', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        assert.deepEqual(yield* placesOf('spb', 'manual'), ['city:498817']);
        assert.deepEqual(yield* placesOf('england', 'manual'), ['country:GB']);
        assert.deepEqual(yield* placesOf('ес', 'manual'), ['region:eu']);
      }),
    );
  });

  test('a region removed from regions.ts is archived, geonames names stay', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const geonames = yield* geonamesAliasCount();
        const without = buildManualSql({
          regions: REGIONS.filter((region) => region.code !== 'dach'),
          aliases: MANUAL_ALIASES,
          countryCodes: COUNTRY_CODES,
        });
        yield* runMigration(without.sql);

        assert.ok((yield* regionArchivedAt('dach')) instanceof Date);
        assert.deepEqual(yield* placesOf('dach', 'manual'), []);
        assert.equal(yield* geonamesAliasCount(), geonames);

        const all = buildManualSql({
          regions: REGIONS,
          aliases: MANUAL_ALIASES,
          countryCodes: COUNTRY_CODES,
        });
        yield* runMigration(all.sql);
        assert.equal(yield* regionArchivedAt('dach'), null);
      }),
    );
  });
});
