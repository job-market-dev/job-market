import { Db } from '../../../packages/db/src/index.ts';

export function listJobs(): readonly string[] {
  return new Db().rows();
}
