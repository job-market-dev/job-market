import { Schema } from 'effect';

export class TelegramRequestError extends Schema.TaggedError<TelegramRequestError>()(
  'TelegramRequestError',
  { channel: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Request for page of channel ${this.channel} failed`;
  }
}
