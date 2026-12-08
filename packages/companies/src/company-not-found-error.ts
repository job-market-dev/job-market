import { Schema } from 'effect';

export class CompanyNotFoundError extends Schema.TaggedError<CompanyNotFoundError>()(
  'CompanyNotFoundError',
  { id: Schema.String },
) {
  override get message(): string {
    return `Company ${this.id} not found`;
  }
}
