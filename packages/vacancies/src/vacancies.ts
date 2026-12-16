import {
  Db,
  vacancies,
  vacancyLocations,
  vacancySkills,
} from '@job-market/database';
import { resolvePlaces } from '@job-market/geo/server';
import { eq, sql } from 'drizzle-orm';
import { Context, DateTime, Effect, flow, Layer } from 'effect';

import { latestUsdRate } from './currency-rates.ts';
import { vacancyColumnsOf } from './new-vacancy.ts';
import type { NewVacancy } from './new-vacancy.ts';
import {
  loadOccupationLeaves,
  resolveOccupation,
} from './occupation-catalog.ts';
import { closeVacancies, reopenGoneVacancies } from './vacancy-closing.ts';
import type { PlaceWords } from './vacancy-fields.ts';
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
        vacancyId: string | null,
      ) {
        const { fields } = newVacancy;
        const occupationId = yield* resolveOccupation(fields.occupationId);
        const currency = fields.salary?.currency ?? null;
        const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
        const storedUsdRate =
          currency === null || currency === 'USD'
            ? undefined
            : yield* latestUsdRate(currency, today);
        const columns = vacancyColumnsOf(
          newVacancy,
          occupationId,
          storedUsdRate,
        );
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
        const { locations } = newVacancy.places;
        if (locations.length > 0)
          yield* db
            .insert(vacancyLocations)
            .values(
              locations.map((location) =>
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
      }, withDb);

      return {
        loadOccupationLeaves: loadLeaves,
        locatePlaces,
        save,
        close: flow(closeVacancies, withDb),
        reopen: flow(reopenGoneVacancies, withDb),
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
