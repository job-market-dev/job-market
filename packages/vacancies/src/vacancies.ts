import { Db, vacancies, vacancyLocations } from '@job-market/database';
import { resolvePlaces } from '@job-market/geo/server';
import { Context, DateTime, Effect, Layer } from 'effect';

import { latestUsdRate } from './currency-rates.ts';
import { searchVectorOf, newVacancyOf } from './new-vacancy.ts';
import type { NewVacancy } from './new-vacancy.ts';
import {
  loadOccupationLeaves,
  resolveOccupation,
} from './occupation-catalog.ts';
import { salaryMonthUsd } from './salary-month-usd.ts';
import type { PlaceWords } from './vacancy-fields.ts';
import type { VacancyFilters } from './vacancy-page.ts';
import { loadLiveVacancyPage, loadVacancyFacets } from './vacancy-page.ts';
import { GeoError, locatedPlacesOf } from './vacancy-places.ts';
import type { NamedPlace } from './vacancy-places.ts';

export class Vacancies extends Context.Service<Vacancies>()(
  '@job-market/vacancies/Vacancies',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;
      const withDb = Effect.provideService(Db, db);

      const loadLeaves = Effect.fn('Vacancies.loadOccupationLeaves')(
        function* () {
          return yield* loadOccupationLeaves();
        },
        withDb,
      );

      const locatePlaces = Effect.fn('Vacancies.locatePlaces')(function* (
        places: readonly (typeof PlaceWords.Type)[],
      ) {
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
      }, withDb);

      const save = Effect.fn('Vacancies.save')(function* (
        newVacancy: NewVacancy,
      ) {
        const { fields } = newVacancy;
        const occupationId = yield* resolveOccupation(fields.occupationId);
        const currency = fields.salary?.currency ?? null;
        const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
        const storedUsdRate =
          currency === null || currency === 'USD'
            ? undefined
            : yield* latestUsdRate(currency, today);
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
      }, withDb);

      const list = Effect.fn('Vacancies.list')(function* (
        filters: VacancyFilters,
        page: number,
        now: DateTime.Utc,
      ) {
        return yield* loadLiveVacancyPage(filters, page, now);
      }, withDb);

      const facets = Effect.fn('Vacancies.facets')(function* (
        filters: VacancyFilters,
        now: DateTime.Utc,
      ) {
        return yield* loadVacancyFacets(filters, now);
      }, withDb);

      return {
        loadOccupationLeaves: loadLeaves,
        locatePlaces,
        save,
        list,
        facets,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
