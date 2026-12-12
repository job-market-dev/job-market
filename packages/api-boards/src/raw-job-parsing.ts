import { Db } from '@job-market/database';
import { saveVacancy } from '@job-market/vacancies';
import { Effect } from 'effect';

import { RawJobExtractor } from './raw-job-extractor.ts';
import { linkRawJob, listPendingRawJobs, markRawJobFailed } from './raw-job.ts';
import type { ClaimedRawJob, RawJobOutcome } from './raw-job.ts';
import { vacancyDraftOf } from './vacancy-draft.ts';

const RAW_JOBS_PER_RUN = 20;
const PARSE_CONCURRENCY = 5;

export type RawJobParsingRun = {
  readonly done: number;
  readonly failed: number;
  readonly skipped: number;
};

const parseRawJob = Effect.fn('parseRawJob')(function* (rawJob: ClaimedRawJob) {
  const extractor = yield* RawJobExtractor;
  const db = yield* Db;
  const markFailed = (error: Error) => markRawJobFailed(rawJob.id, error);

  return yield* extractor.extract(rawJob).pipe(
    Effect.flatMap((answer) =>
      db.transaction(() =>
        saveVacancy(vacancyDraftOf(rawJob, answer)).pipe(
          Effect.flatMap((vacancyId) => linkRawJob(rawJob.id, vacancyId)),
        ),
      ),
    ),
    Effect.as<RawJobOutcome>('done'),
    Effect.catchTag('RawJobAlreadyParsed', () =>
      Effect.succeed<RawJobOutcome>('skipped'),
    ),
    Effect.catchTag('TimeoutError', markFailed),
    Effect.catchReasons('AiError', {
      StructuredOutputError: markFailed,
      InvalidOutputError: markFailed,
      ContentPolicyError: markFailed,
    }),
  );
});

export const runRawJobParsing = Effect.fn('runRawJobParsing')(function* () {
  const pending = yield* listPendingRawJobs(RAW_JOBS_PER_RUN);
  const outcomes = yield* Effect.forEach(pending, parseRawJob, {
    concurrency: PARSE_CONCURRENCY,
  });
  const run: RawJobParsingRun = {
    done: outcomes.filter((outcome) => outcome === 'done').length,
    failed: outcomes.filter((outcome) => outcome === 'failed').length,
    skipped: outcomes.filter((outcome) => outcome === 'skipped').length,
  };
  return run;
});
