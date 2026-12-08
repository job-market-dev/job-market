import { Schema } from 'effect';

export class ApifyRequestError extends Schema.TaggedError<ApifyRequestError>()(
  'ApifyRequestError',
  {
    actorId: Schema.optional(Schema.String),
    runId: Schema.optional(Schema.String),
    statusCode: Schema.optional(Schema.Number),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    const target =
      this.actorId === undefined
        ? `run ${this.runId ?? 'unknown'}`
        : `actor ${this.actorId}`;
    return `Apify request for ${target} failed`;
  }
}
