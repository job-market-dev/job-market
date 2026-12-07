import { Schema } from 'effect';

export class ClassificationError extends Schema.TaggedError<ClassificationError>()(
  'ClassificationError',
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return 'Classification failed';
  }
}
