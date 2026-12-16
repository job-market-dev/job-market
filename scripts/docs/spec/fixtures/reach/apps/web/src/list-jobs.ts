import { Db } from '../../../packages/db/src/index.ts';
import { countJobs } from './count-jobs.ts';

const jobQueries = { countJobs };

export function listJobs(): readonly string[] {
  return jobQueries.countJobs() > 0 ? new Db().rows() : [];
}
