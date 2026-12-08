import { Schema } from 'effect';

export class EnqueueError extends Schema.TaggedError<EnqueueError>()(
  'EnqueueError',
  { queue: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Enqueueing jobs to ${this.queue} failed`;
  }
}
