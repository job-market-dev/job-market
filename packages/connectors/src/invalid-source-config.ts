import { Schema } from 'effect';

export class InvalidSourceConfig extends Schema.TaggedError<InvalidSourceConfig>()(
  'InvalidSourceConfig',
  { sourceKey: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Config of source ${this.sourceKey} is invalid`;
  }
}
