import { Db, vacancies, vacancyLocations } from '@job-market/database';
import { resolvePlaces } from '@job-market/geo/server';
import { Context, DateTime, Effect, Layer } from 'effect';

import { latestUsdRate } from './currency-rates.ts';
import { vacancyFingerprint } from './fingerprint.ts';
import { searchVectorOf } from './new-vacancy.ts';
import type { NewVacancy } from './new-vacancy.ts';
import {
  loadOccupationLeaves,
  resolveOccupation,
} from './occupation-catalog.ts';
import { salaryMonthUsd } from './salary-month-usd.ts';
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
            source: newVacancy.source,
            sourceUrl: newVacancy.sourceUrl,
            sourceName: newVacancy.sourceName,
            postedAt: newVacancy.postedAt,
            expiresAt: newVacancy.expiresAt,
            companyId: newVacancy.companyId,
            language: fields.language,
            fingerprint: vacancyFingerprint(fields),
            title: fields.title,
            occupationId,
            suggestedOccupation: fields.suggestedOccupation,
            seniorities: [...fields.seniorities],
            experienceYearsMin: fields.experienceYearsMin,
            company: fields.company,
            companyUrl: fields.companyUrl,
            hiringParty: fields.hiringParty,
            workplace: fields.workplace,
            isRemoteFromAnywhere: newVacancy.places.isRemoteFromAnywhere,
            locations: [...newVacancy.places.raws],
            workHours: [...fields.workHours],
            contractTypes: [...fields.contractTypes],
            salaryMin: fields.salary?.min ?? null,
            salaryMax: fields.salary?.max ?? null,
            salaryCurrency: fields.salary?.currency ?? null,
            salaryPeriod: fields.salary?.period ?? null,
            salaryGross: fields.salary?.gross ?? null,
            salaryRaw: fields.salary?.raw ?? null,
            salaryMonthMinUsd: monthUsd.min,
            salaryMonthMaxUsd: monthUsd.max,
            salarySource: newVacancy.salarySource,
            equity: fields.equity,
            languages: fields.languages,
            relocation: fields.relocation,
            visaSponsorship: fields.visaSponsorship,
            apply: fields.apply,
            summary: fields.summary,
            responsibilities: [...fields.responsibilities],
            requirements: [...fields.requirements],
            benefits: [...fields.benefits],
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

      return { loadOccupationLeaves: loadLeaves, locatePlaces, save };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
