import { Schema } from 'effect';

export class TickEnqueueError extends Schema.TaggedError<TickEnqueueError>()(
  'TickEnqueueError',
  {
    due: Schema.Number,
    enqueued: Schema.Number,
    releaseFailure: Schema.optional(Schema.Defect()),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    const sent = `Enqueueing drain jobs failed: ${String(this.enqueued)} of ${String(this.due)} sent`;
    const unsent = String(this.due - this.enqueued);
    if (this.releaseFailure === undefined) {
      return `${sent}, ${unsent} sources returned to the next tick`;
    }
    return `${sent}; returning ${unsent} sources failed`;
  }
}
