import { Schema } from 'effect';

export class RunNotAllowed extends Schema.TaggedError<RunNotAllowed>()(
  'RunNotAllowed',
  { reason: Schema.String },
) {}
