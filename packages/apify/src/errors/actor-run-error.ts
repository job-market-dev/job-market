import { Schema } from 'effect';

export class ActorRunError extends Schema.TaggedError<ActorRunError>()(
  'ActorRunError',
  { runId: Schema.String, status: Schema.String },
) {
  override get message(): string {
    return `Actor run ${this.runId} finished with status ${this.status}`;
  }
}
