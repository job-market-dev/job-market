import { Db, vacancies, vacancyLocations } from '@job-market/database';
import { DateTime, Effect } from 'effect';

import { CurrencyRates } from '../../currency-rate/currency-rates.ts';
import { newVacancyOf, searchVectorOf } from '../internal/new-vacancy.ts';
import { resolveOccupation } from '../internal/occupations.ts';
import { salaryMonthUsd } from '../internal/salary.ts';
import type { NewVacancy } from '../types.ts';

export const save = Effect.gen(function* () {
  const db = yield* Db;
  const currencyRates = yield* CurrencyRates;
  return Effect.fn('Vacancies.save')(
    function* (newVacancy: NewVacancy) {
      const { fields } = newVacancy;
      const occupationId = yield* resolveOccupation(fields.occupationId);
      const currency = fields.salary?.currency ?? null;
      const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
      const storedUsdRate =
        currency === null || currency === 'USD'
          ? undefined
          : yield* currencyRates.latestUsd(currency, today);
      const monthUsd = salaryMonthUsd(fields.salary, storedUsdRate);
      const [row] = yield* db
        .insert(vacancies)
        .values({
          ...newVacancyOf(newVacancy, occupationId, monthUsd),
          searchVector: searchVectorOf(newVacancy),
        })
        .returning({ id: vacancies.id });
      if (row === undefined)
        return yield* Effect.die('INSERT вакансии не вернул строку');
      const { locations } = newVacancy.places;
      if (locations.length > 0)
        yield* db
          .insert(vacancyLocations)
          .values(
            locations.map((location) =>
              Object.assign({ vacancyId: row.id }, location),
            ),
          );
      return row.id;
    },
    Effect.provideService(Db, db),
  );
});
