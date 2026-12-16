import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, geoCities } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

import { placeKey } from '../place.ts';
import { resolvePlaces } from '../resolve.ts';
import type { PlaceInput, ResolvedPlace } from '../resolve.ts';
import {
  runCountingQueries,
  runInRolledBackTransaction,
  runOnTestDb,
  runOnUnreachableDb,
} from './db.test-utils.ts';

const SAINT_PETERSBURG = 498_817;

function brief(result: ResolvedPlace): string {
  if (result.status === 'resolved') {
    return placeKey(result.place);
  }
  if (result.status === 'partial') {
    const { field, reason } = result.unresolved;
    return `partial ${placeKey(result.place)} ${field} ${reason}`;
  }
  return `unresolved ${result.reason}`;
}

async function resolveBrief(inputs: readonly PlaceInput[]): Promise<string[]> {
  const results = await runOnTestDb(resolvePlaces(inputs));
  return results.map((result) => brief(result));
}

describe('resolvePlaces', () => {
  test('answers every input in order', async () => {
    assert.deepEqual(
      await resolveBrief([
        { city: 'Питер' },
        { country: 'UK' },
        { region: 'EU' },
        { city: 'Paris' },
        { city: 'Alexandria', country: 'US' },
        { city: 'Нарния' },
      ]),
      [
        `city:${SAINT_PETERSBURG}`,
        'country:GB',
        'region:eu',
        'city:2988507',
        'partial country:US city ambiguous',
        'unresolved not_found',
      ],
    );
  });

  test('a city is picked by population only when it is five times bigger', async () => {
    assert.deepEqual(await resolveBrief([{ city: 'Alexandria' }]), [
      'city:361058',
    ]);
  });

  test('a recognised country narrows the cities', async () => {
    assert.deepEqual(
      await resolveBrief([{ city: 'Paris', country: 'United States' }]),
      ['city:4717560'],
    );
  });

  test('a field is searched only among its kind of places', async () => {
    assert.deepEqual(
      await resolveBrief([{ city: 'UK' }, { country: 'Paris' }]),
      ['unresolved not_found', 'unresolved not_found'],
    );
  });

  test('worldwide phrases in any field are anywhere', async () => {
    assert.deepEqual(
      await resolveBrief([{ city: 'worldwide' }, { country: 'Весь мир' }]),
      ['anywhere', 'anywhere'],
    );
  });

  test('a city carries its country and names', async () => {
    assert.deepEqual(await runOnTestDb(resolvePlaces([{ city: 'спб' }])), [
      {
        status: 'resolved',
        place: { kind: 'city', id: SAINT_PETERSBURG, countryCode: 'RU' },
        city: {
          name: 'Saint Petersburg',
          nameRu: 'Санкт-Петербург',
          nameEn: null,
        },
      },
    ]);
  });

  test('an archived city is not found', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const db = yield* Db;
        yield* db
          .update(geoCities)
          .set({ archivedAt: yield* DateTime.nowAsDate })
          .where(eq(geoCities.id, SAINT_PETERSBURG));
        const results = yield* resolvePlaces([
          { city: 'Питер', country: 'Россия' },
        ]);
        assert.deepEqual(
          results.map((result) => brief(result)),
          ['partial country:RU city not_found'],
        );
      }),
    );
  });

  test('an empty batch and anywhere-only inputs do not query the database', async () => {
    assert.deepEqual(await runOnUnreachableDb(resolvePlaces([])), []);
    assert.deepEqual(
      (await runOnUnreachableDb(resolvePlaces([{ city: 'anywhere' }]))).map(
        (result) => brief(result),
      ),
      ['anywhere'],
    );
  });

  test('a batch of inputs is resolved with one query', async () => {
    const { value, queries } = await runCountingQueries(
      resolvePlaces([
        { city: 'Berlin' },
        { region: 'EU' },
        { city: 'Paris', country: 'United States' },
      ]),
    );

    assert.equal(queries, 1);
    assert.deepEqual(
      value.map((result) => brief(result)),
      ['city:2950159', 'region:eu', 'city:4717560'],
    );
  });
});
