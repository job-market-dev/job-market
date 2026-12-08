import { Schema } from 'effect';

export class ReadError extends Schema.TaggedError<ReadError>()('ReadError', {
  reader: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Reader ${this.reader} failed`;
  }
}
