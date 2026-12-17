import type { OccupationLeaf } from '@job-market/vacancies';
import { Duration, Effect } from 'effect';
import { LanguageModel, Prompt } from 'effect/ai';

import type { ProviderVacancyToParse } from '../../provider-vacancy/provider-vacancy.ts';
import {
  ModelVacancyFields,
  providerVacancyForModel,
  providerVacancyInstructions,
} from '../prompt.ts';

const MODEL_CALL_TIMEOUT = Duration.seconds(60);

export const extract = Effect.gen(function* () {
  const model = yield* LanguageModel.LanguageModel;
  return Effect.fn('Extractor.extract')(function* (
    providerVacancy: ProviderVacancyToParse,
    occupationLeaves: readonly OccupationLeaf[],
  ) {
    const { value } = yield* model.generateObject({
      objectName: 'vacancy',
      schema: ModelVacancyFields,
      prompt: Prompt.make([
        {
          role: 'system',
          content: providerVacancyInstructions(occupationLeaves),
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: providerVacancyForModel(providerVacancy),
            },
          ],
        },
      ]),
    });
    return value;
  }, Effect.timeout(MODEL_CALL_TIMEOUT));
});
