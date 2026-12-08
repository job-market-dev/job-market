import { Schema } from 'effect';

export class TelegramPageError extends Schema.TaggedError<TelegramPageError>()(
  'TelegramPageError',
  { channel: Schema.String, reason: Schema.String },
) {
  override get message(): string {
    return `Page of channel ${this.channel} has unexpected shape: ${this.reason}`;
  }
}
