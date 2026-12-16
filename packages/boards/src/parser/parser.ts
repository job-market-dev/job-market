import { Db } from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import type { NewVacancy } from '@job-market/vacancies';
import { Cause, Context, Effect, Layer, Result } from 'effect';
import { AiError } from 'effect/ai';

import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import type { ProviderVacancyToParse } from '../provider-vacancy/provider-vacancy.ts';
import { Extractor } from './extractor.ts';
import { newVacancyOf } from './new-vacancy.ts';

export type ParseReport = 'done' | 'failed' | 'skipped';

function failsOnlyThisProviderVacancy(
  error: AiError.AiError | Cause.TimeoutError,
): boolean {
  return (
    Cause.isTimeoutError(error) ||
    error.reason instanceof AiError.StructuredOutputError ||
    error.reason instanceof AiError.InvalidOutputError ||
    error.reason instanceof AiError.ContentPolicyError
  );
}

export class Parser extends Context.Service<Parser>()(
  '@job-market/boards/Parser',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;
      const providerVacancies = yield* ProviderVacancies;
      const vacancies = yield* Vacancies;
      const extractor = yield* Extractor;

      const saveAndLink = Effect.fn('Parser.saveAndLink')(function* (
        providerVacancy: ProviderVacancyToParse,
        newVacancy: NewVacancy,
      ) {
        yield* providerVacancies.lockToLink(
          providerVacancy.id,
          providerVacancy.contentHash,
        );
        const vacancyId = yield* vacancies.save(
          newVacancy,
          providerVacancy.vacancyId,
        );
        yield* providerVacancies.link(providerVacancy.id, vacancyId);
      });

      const parse = Effect.fn('Parser.parse')(function* (
        providerVacancyId: string,
      ) {
        const providerVacancy =
          yield* providerVacancies.load(providerVacancyId);
        if (
          providerVacancy?.status !== 'pending' ||
          providerVacancy.closedAt !== null
        )
          return 'skipped' satisfies ParseReport;

        const occupationLeaves = yield* vacancies.loadOccupationLeaves();
        const answer = yield* Effect.result(
          extractor.extract(providerVacancy, occupationLeaves),
        );
        if (Result.isFailure(answer)) {
          if (!failsOnlyThisProviderVacancy(answer.failure))
            return yield* answer.failure;
          yield* Effect.logWarning(
            'Provider vacancy parse failed',
            Cause.fail(answer.failure),
          ).pipe(Effect.annotateLogs({ providerVacancyId }));
          const marked = yield* providerVacancies.markFailed(
            providerVacancyId,
            providerVacancy.contentHash,
            answer.failure,
          );
          return (marked ? 'failed' : 'skipped') satisfies ParseReport;
        }

        const places = yield* vacancies.locatePlaces(answer.success.places);
        const newVacancy = newVacancyOf(
          providerVacancy,
          answer.success,
          places,
        );

        return yield* db
          .transaction(() => saveAndLink(providerVacancy, newVacancy))
          .pipe(
            Effect.as<ParseReport>('done'),
            Effect.catchTag('ProviderVacancyAlreadyParsed', () =>
              Effect.succeed<ParseReport>('skipped'),
            ),
          );
      });

      return { parse };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([
      Db.layer,
      ProviderVacancies.layer,
      Vacancies.layer,
      Extractor.layer,
    ]),
  );
}
