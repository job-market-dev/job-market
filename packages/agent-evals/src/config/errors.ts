import { Schema } from 'effect';

export class ConfigNameTaken extends Schema.TaggedError<ConfigNameTaken>()(
  'ConfigNameTaken',
  { name: Schema.String },
) {}
