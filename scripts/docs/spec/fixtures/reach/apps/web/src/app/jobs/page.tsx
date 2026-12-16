import { listJobs } from '../../list-jobs.ts';

export default function Page(): readonly string[] {
  return listJobs();
}
