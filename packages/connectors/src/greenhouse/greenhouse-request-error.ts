import { Schema } from 'effect';

export class GreenhouseRequestError extends Schema.TaggedError<GreenhouseRequestError>()(
  'GreenhouseRequestError',
  { board: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Greenhouse board ${this.board} request failed`;
  }
}
