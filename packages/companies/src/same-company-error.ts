import { Schema } from 'effect';

export class SameCompanyError extends Schema.TaggedError<SameCompanyError>()(
  'SameCompanyError',
  { id: Schema.String },
) {
  override get message(): string {
    return `Company ${this.id} cannot be merged into itself`;
  }
}
