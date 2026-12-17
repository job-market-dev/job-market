import { Result, Schema } from 'effect';
import { parse } from 'smol-toml';

import type { EvalTask } from '../types.ts';

const DEFAULT_TIMEOUT_MINUTES = 45;

const TaskToml = Schema.Struct({
  issue: Schema.Int,
  title: Schema.String,
  timeout_minutes: Schema.optional(Schema.Int),
  p2p: Schema.optional(Schema.Array(Schema.String)),
});

const decodeTaskToml = Schema.decodeUnknownResult(TaskToml);

export function evalTaskOf(id: string, toml: string): EvalTask | undefined {
  let data: unknown;
  try {
    data = parse(toml);
  } catch {
    return undefined;
  }
  const decoded = decodeTaskToml(data);
  if (Result.isFailure(decoded)) return undefined;
  const task = decoded.success;
  return {
    id,
    issue: task.issue,
    title: task.title,
    timeoutMinutes: task.timeout_minutes ?? DEFAULT_TIMEOUT_MINUTES,
    validated: task.p2p !== undefined,
  };
}
