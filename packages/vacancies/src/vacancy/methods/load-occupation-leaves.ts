import { Db } from '@job-market/database';
import { Effect } from 'effect';

import {
  loadOccupations,
  occupationLeavesOf,
} from '../internal/occupations.ts';

export const loadOccupationLeaves = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.loadOccupationLeaves')(
    function* () {
      return occupationLeavesOf(yield* loadOccupations());
    },
    Effect.provideService(Db, db),
  );
});
