import { Schema } from 'effect';

export class ExtractionError extends Schema.TaggedError<ExtractionError>()(
  'ExtractionError',
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return 'Vacancy extraction failed';
  }
}
