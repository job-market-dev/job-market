import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { COUNTRY_CODES } from '../src/generated/countries.ts';
import { REGIONS } from '../src/regions.ts';
import {
  inRolledBackTransaction,
  readOnTestDb,
  runMigration,
} from './db.test-utils.ts';
import type { Transaction } from './db.test-utils.ts';
import { MANUAL_ALIASES } from './manual-aliases.ts';
import { buildManualSql } from './manual.ts';

function geonamesAliasCount(tx: Transaction) {
  return tx
    .execute<{ n: number }>(
      "SELECT count(*)::int AS n FROM geo_aliases WHERE source = 'geonames'",
      'objects',
    )
    .pipe(Effect.map((rows) => rows.at(0)?.n));
}

function placesOf(tx: Transaction, normalized: string, source: string) {
  return tx
    .execute<{ place: string }>(
      sql`SELECT coalesce('country:' || country_code, 'region:' || region_code, 'city:' || city_id)
      AS place FROM geo_aliases WHERE normalized = ${normalized} AND source = ${source} ORDER BY place`,
      'objects',
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.place)));
}

function regionArchivedAt(tx: Transaction, code: string) {
  return tx
    .execute<{ archived_at: Date | null }>(
      sql`SELECT archived_at FROM geo_regions WHERE code = ${code}`,
      'objects',
    )
    .pipe(Effect.map((rows) => rows.at(0)?.archived_at));
}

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
    await inRolledBackTransaction((tx) =>
      Effect.gen(function* () {
        assert.deepEqual(yield* placesOf(tx, 'spb', 'manual'), ['city:498817']);
        assert.deepEqual(yield* placesOf(tx, 'england', 'manual'), [
          'country:GB',
        ]);
        assert.deepEqual(yield* placesOf(tx, 'ес', 'manual'), ['region:eu']);
      }),
    );
  });

  test('a region removed from regions.ts is archived, geonames names stay', async () => {
    await inRolledBackTransaction((tx) =>
      Effect.gen(function* () {
        const geonames = yield* geonamesAliasCount(tx);
        const without = buildManualSql({
          regions: REGIONS.filter((region) => region.code !== 'dach'),
          aliases: MANUAL_ALIASES,
          countryCodes: COUNTRY_CODES,
        });
        yield* runMigration(tx, without.sql);

        assert.ok((yield* regionArchivedAt(tx, 'dach')) instanceof Date);
        assert.deepEqual(yield* placesOf(tx, 'dach', 'manual'), []);
        assert.equal(yield* geonamesAliasCount(tx), geonames);

        const all = buildManualSql({
          regions: REGIONS,
          aliases: MANUAL_ALIASES,
          countryCodes: COUNTRY_CODES,
        });
        yield* runMigration(tx, all.sql);
        assert.equal(yield* regionArchivedAt(tx, 'dach'), null);
      }),
    );
  });
});
