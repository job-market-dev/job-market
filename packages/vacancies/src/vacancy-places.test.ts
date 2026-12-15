import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, vacancies, vacancyLocations } from '@job-market/database';
import { asc, eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { runInRolledBackTransaction } from './db.test-utils.ts';
import { saveVacancy } from './save-vacancy.ts';
import type { PlaceWords } from './vacancy-fields.ts';
import { locatePlaces, replaceVacancyLocations } from './vacancy-places.ts';
import { vacancyDraft } from './vacancy.test-utils.ts';

const BERLIN = 2_950_159;

function place(
  raw: string,
  words: Partial<Omit<typeof PlaceWords.Type, 'raw'>>,
): typeof PlaceWords.Type {
  return {
    raw,
    country: null,
    city: null,
    region: null,
    remote: false,
    ...words,
  };
}

const locationsOf = Effect.fn('locationsOf')(function* (vacancyId: string) {
  const db = yield* Db;
  return yield* db
    .select({
      position: vacancyLocations.position,
      role: vacancyLocations.role,
      resolution: vacancyLocations.resolution,
      regionCode: vacancyLocations.regionCode,
      countryCode: vacancyLocations.countryCode,
      cityId: vacancyLocations.cityId,
      raw: vacancyLocations.raw,
    })
    .from(vacancyLocations)
    .where(eq(vacancyLocations.vacancyId, vacancyId))
    .orderBy(asc(vacancyLocations.position));
});

const vacancyPlacesOf = Effect.fn('vacancyPlacesOf')(function* (
  vacancyId: string,
) {
  const db = yield* Db;
  const [row] = yield* db
    .select({
      locations: vacancies.locations,
      isRemoteFromAnywhere: vacancies.isRemoteFromAnywhere,
    })
    .from(vacancies)
    .where(eq(vacancies.id, vacancyId));
  return row;
});

const saveWithPlaces = Effect.fn('saveWithPlaces')(function* (
  places: readonly (typeof PlaceWords.Type)[],
) {
  const located = yield* locatePlaces(places);
  return yield* saveVacancy({
    ...vacancyDraft,
    places: located,
    fields: { ...vacancyDraft.fields, places },
  });
});

const office = { regionCode: null, countryCode: null, cityId: null };

describe('locatePlaces and saveVacancy', () => {
  test('every place becomes a row by the outcome of the directory', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyId = yield* saveWithPlaces([
          place('Germany', { country: 'Germany' }),
          place('Berlin, Germany', { city: 'Berlin', country: 'Germany' }),
          place('Remote — EU', { region: 'EU', remote: true }),
          place('Narnia, Germany', { city: 'Narnia', country: 'Germany' }),
          place('Narnia', { city: 'Narnia' }),
          place('Springfield', { city: 'Springfield' }),
        ]);

        assert.deepEqual(yield* locationsOf(vacancyId), [
          {
            ...office,
            position: 0,
            role: 'office',
            resolution: 'resolved',
            countryCode: 'DE',
            raw: 'Germany',
          },
          {
            ...office,
            position: 1,
            role: 'office',
            resolution: 'resolved',
            countryCode: 'DE',
            cityId: BERLIN,
            raw: 'Berlin, Germany',
          },
          {
            ...office,
            position: 2,
            role: 'hiring',
            resolution: 'resolved',
            regionCode: 'eu',
            raw: 'Remote — EU',
          },
          {
            ...office,
            position: 3,
            role: 'office',
            resolution: 'partial',
            countryCode: 'DE',
            raw: 'Narnia, Germany',
          },
          {
            ...office,
            position: 4,
            role: 'office',
            resolution: 'not_found',
            raw: 'Narnia',
          },
          {
            ...office,
            position: 5,
            role: 'office',
            resolution: 'ambiguous',
            raw: 'Springfield',
          },
        ]);
      }),
    );
  });

  test('anywhere gives no row but the flag, an empty place is skipped', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyId = yield* saveWithPlaces([
          place('Worldwide', { region: 'Worldwide', remote: true }),
          place(' ', { country: 'Germany' }),
          place('Berlin', { city: 'Berlin' }),
        ]);

        assert.deepEqual(yield* vacancyPlacesOf(vacancyId), {
          locations: ['Worldwide', 'Berlin'],
          isRemoteFromAnywhere: true,
        });
        assert.deepEqual(
          (yield* locationsOf(vacancyId)).map(
            ({ position, raw }) => `${position} ${raw}`,
          ),
          ['2 Berlin'],
        );
      }),
    );
  });

  test('writing the places again replaces them', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyId = yield* saveWithPlaces([
          place('Berlin', { city: 'Berlin' }),
          place('Germany', { country: 'Germany' }),
        ]);

        const located = yield* locatePlaces([
          place('Remote — EU', { region: 'EU', remote: true }),
        ]);
        yield* replaceVacancyLocations(vacancyId, located.locations);

        assert.deepEqual(
          (yield* locationsOf(vacancyId)).map(
            ({ position, raw }) => `${position} ${raw}`,
          ),
          ['0 Remote — EU'],
        );
      }),
    );
  });
});
