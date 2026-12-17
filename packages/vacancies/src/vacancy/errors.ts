import { Schema } from 'effect';

export class GeoError extends Schema.TaggedError<GeoError>()('GeoError', {
  cause: Schema.Defect(),
}) {}
