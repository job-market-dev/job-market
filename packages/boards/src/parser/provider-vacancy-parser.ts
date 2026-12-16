import { Db } from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import type { VacancyDraft } from '@job-market/vacancies';
import { Cause, Context, Effect, Layer, Result } from 'effect';
import { AiError } from 'effect/ai';

import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import { ProviderVacancyExtractor } from './provider-vacancy-extractor.ts';
import { vacancyDraftOf } from './vacancy-draft.ts';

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

export class ProviderVacancyParser extends Context.Service<ProviderVacancyParser>()(
  '@job-market/boards/ProviderVacancyParser',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;
      const providerVacancies = yield* ProviderVacancies;
      const vacancies = yield* Vacancies;
      const extractor = yield* ProviderVacancyExtractor;

      const saveAndLink = Effect.fn('ProviderVacancyParser.saveAndLink')(
        function* (providerVacancyId: string, draft: VacancyDraft) {
          const vacancyId = yield* vacancies.save(draft);
          yield* providerVacancies.link(providerVacancyId, vacancyId);
        },
      );

      const parse = Effect.fn('ProviderVacancyParser.parse')(function* (
        providerVacancyId: string,
      ) {
        const providerVacancy =
          yield* providerVacancies.load(providerVacancyId);
        if (providerVacancy?.status !== 'pending')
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
            answer.failure,
          );
          return (marked ? 'failed' : 'skipped') satisfies ParseReport;
        }

        const places = yield* vacancies.locatePlaces(answer.success.places);
        const draft = vacancyDraftOf(providerVacancy, answer.success, places);

        return yield* db
          .transaction(() => saveAndLink(providerVacancyId, draft))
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
      ProviderVacancyExtractor.layer,
    ]),
  );
}
