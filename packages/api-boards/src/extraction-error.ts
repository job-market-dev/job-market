import { Schema } from 'effect';

export class ExtractionError extends Schema.TaggedError<ExtractionError>()(
  'ExtractionError',
  { rawJobId: Schema.String, cause: Schema.Defect() },
) {}
