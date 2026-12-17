import { Schema } from 'effect';

export class ProviderVacancyAlreadyParsed extends Schema.TaggedError<ProviderVacancyAlreadyParsed>()(
  'ProviderVacancyAlreadyParsed',
  { providerVacancyId: Schema.String },
) {}
