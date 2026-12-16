import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { placeKey } from '../place.ts';
import { searchPlaces } from '../search.ts';
import type { SearchOptions } from '../search.ts';
import { runOnTestDb, runOnUnreachableDb } from './db.test-utils.ts';

async function search(
  query: string,
  options: SearchOptions,
): Promise<string[]> {
  const suggestions = await runOnTestDb(searchPlaces(query, options));
  return suggestions.map(({ place, label }) => `${placeKey(place)} ${label}`);
}

describe('searchPlaces', () => {
  test('countries and regions first, then cities by population', async () => {
    assert.deepEqual(await search('бер', { locale: 'ru', limit: 3 }), [
      'country:BM Бермудские о-ва',
      'city:2950159 Берлин, Германия',
      'city:1275198 Берхампур, Индия',
    ]);
  });

  test('regions come before countries', async () => {
    const found = await search('eu', { locale: 'en', limit: 50 });
    assert.equal(found[0], 'region:eu European Union');
    assert.ok(found.some((line) => line.startsWith('city:')));
  });

  test('a place matched by several names appears once', async () => {
    const found = await search('peter', { locale: 'ru', limit: 50 });
    assert.equal(
      found.filter((line) => line.startsWith('city:498817 ')).length,
      1,
    );
  });

  test('a query shorter than two characters does not query the database', async () => {
    assert.deepEqual(
      await runOnUnreachableDb(
        searchPlaces(' б ', { locale: 'ru', limit: 10 }),
      ),
      [],
    );
  });
});
