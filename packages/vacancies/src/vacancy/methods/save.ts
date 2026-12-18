import {
  Db,
  vacancies,
  vacancyLocations,
  vacancySkills,
} from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

import { CurrencyRates } from '../../currency-rate/currency-rates.ts';
import {
  newVacancyOf,
  searchVectorOf,
  searchedVacancyOf,
} from '../internal/new-vacancy.ts';
import { resolveOccupation } from '../internal/occupations.ts';
import { locatePlaces } from '../internal/places.ts';
import { salaryMonthUsd } from '../internal/salary.ts';
import type { NewVacancy } from '../types.ts';

export const save = Effect.gen(function* () {
  const db = yield* Db;
  const currencyRates = yield* CurrencyRates;
  return Effect.fn('Vacancies.save')(
    function* (newVacancy: NewVacancy, vacancyId: string | null) {
      const { fields } = newVacancy;
      const places = yield* locatePlaces(fields.places);
      const occupationId = yield* resolveOccupation(fields.occupationId);
      const currency = fields.salary?.currency ?? null;
      const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
      const storedUsdRate =
        currency === null || currency === 'USD'
          ? undefined
          : yield* currencyRates.latestUsd(currency, today);
      const monthUsd = salaryMonthUsd(fields.salary, storedUsdRate);
      const columns = {
        ...newVacancyOf(newVacancy, places, occupationId, monthUsd),
        searchVector: searchVectorOf(searchedVacancyOf(newVacancy)),
      };
      const [row] = yield* db
        .insert(vacancies)
        .values({ ...columns, id: vacancyId ?? undefined })
        .onConflictDoUpdate({
          target: vacancies.id,
          set: { ...columns, updatedAt: sql`now()` },
        })
        .returning({ id: vacancies.id });
      if (row === undefined)
        return yield* Effect.die('INSERT вакансии не вернул строку');
      if (vacancyId !== null) {
        yield* db
          .delete(vacancyLocations)
          .where(eq(vacancyLocations.vacancyId, row.id));
        yield* db
          .delete(vacancySkills)
          .where(eq(vacancySkills.vacancyId, row.id));
      }
      if (places.locations.length > 0)
        yield* db
          .insert(vacancyLocations)
          .values(
            places.locations.map((location) =>
              Object.assign({ vacancyId: row.id }, location),
            ),
          );
      if (fields.skills.length > 0)
        yield* db.insert(vacancySkills).values(
          fields.skills.map((skill, position) => ({
            vacancyId: row.id,
            position,
            raw: skill.raw,
            required: skill.required,
          })),
        );
      return row.id;
    },
    Effect.provideService(Db, db),
  );
});
