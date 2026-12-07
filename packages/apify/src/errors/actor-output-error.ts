import { Schema } from 'effect';

export class ActorOutputError extends Schema.TaggedError<ActorOutputError>()(
  'ActorOutputError',
  { index: Schema.Number, runId: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Item ${String(this.index)} of run ${this.runId} has unexpected shape`;
  }
}
