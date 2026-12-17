import { Db } from '@job-market/database';
import { resolvePlaces } from '@job-market/geo/server';
import { Effect } from 'effect';

import { GeoError } from '../contracts.ts';
import type { PlaceWords } from '../contracts.ts';
import { locatedPlacesOf } from '../places.ts';
import type { NamedPlace } from '../places.ts';

export const locatePlaces = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.locatePlaces')(
    function* (places: readonly (typeof PlaceWords.Type)[]) {
      const named = places.flatMap((words, position): NamedPlace[] =>
        words.raw.trim() === '' ? [] : [{ words, position }],
      );
      const resolved = yield* resolvePlaces(
        named.map(({ words }) => ({
          country: words.country,
          city: words.city,
          region: words.region,
        })),
      ).pipe(Effect.mapError((cause) => new GeoError({ cause })));
      return locatedPlacesOf(named, resolved);
    },
    Effect.provideService(Db, db),
  );
});
