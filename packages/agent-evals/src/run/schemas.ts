import { Schema } from 'effect';

import { ConfigSnapshot } from '../config/schemas.ts';
import { FileSnapshot } from '../trial/schemas.ts';

export const PlannedTask = Schema.Struct({
  task: Schema.String,
  issue: Schema.Int,
  title: Schema.String,
  instruction: Schema.String,
  base_sha: Schema.String,
  reference_sha: Schema.String,
  reference_files: Schema.Array(FileSnapshot),
});
export type PlannedTask = typeof PlannedTask.Type;

export const NewRun = Schema.Struct({
  goal: Schema.String,
  tasks: Schema.NonEmptyArray(Schema.String),
  configs: Schema.NonEmptyArray(ConfigSnapshot),
  repeats: Schema.Int,
  baselineConfig: Schema.NullOr(Schema.String),
});
export type NewRun = typeof NewRun.Type;
