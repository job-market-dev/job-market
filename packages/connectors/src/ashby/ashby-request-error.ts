import { Schema } from 'effect';

export class AshbyRequestError extends Schema.TaggedError<AshbyRequestError>()(
  'AshbyRequestError',
  { board: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Ashby board ${this.board} request failed`;
  }
}
