import { Db } from '@job-market/database';
import { saveVacancy } from '@job-market/vacancies';
import { Cause, Effect } from 'effect';

import { RawJobExtractor } from './raw-job-extractor.ts';
import { linkRawJob, listPendingRawJobs, markRawJobFailed } from './raw-job.ts';
import type { ClaimedRawJob } from './raw-job.ts';
import { vacancyDraftOf } from './vacancy-draft.ts';

const RAW_JOBS_PER_RUN = 20;
const PARSE_CONCURRENCY = 5;

type RawJobOutcome = 'done' | 'failed' | 'skipped';

export type RawJobParsingRun = {
  readonly done: number;
  readonly failed: number;
  readonly skipped: number;
};

const failRawJob = Effect.fn('failRawJob')(function* (
  rawJob: ClaimedRawJob,
  error: Error,
) {
  yield* Effect.logWarning('API raw job parse failed', Cause.fail(error)).pipe(
    Effect.annotateLogs({ rawJobId: rawJob.id }),
  );
  const marked = yield* markRawJobFailed(rawJob.id, error.message);
  const outcome: RawJobOutcome = marked ? 'failed' : 'skipped';
  return outcome;
});

const parseRawJob = Effect.fn('parseRawJob')(
  function* (rawJob: ClaimedRawJob) {
    const extractor = yield* RawJobExtractor;
    const db = yield* Db;
    const answer = yield* extractor.extract(rawJob);
    yield* db.transaction(() =>
      saveVacancy(vacancyDraftOf(rawJob, answer)).pipe(
        Effect.flatMap((vacancyId) => linkRawJob(rawJob.id, vacancyId)),
      ),
    );
    const outcome: RawJobOutcome = 'done';
    return outcome;
  },
  (parse, rawJob) => {
    const fail = (error: Error) => failRawJob(rawJob, error);
    return parse.pipe(
      Effect.catchTag('RawJobAlreadyParsed', () =>
        Effect.succeed<RawJobOutcome>('skipped'),
      ),
      Effect.catchTag('TimeoutError', fail),
      Effect.catchReasons('AiError', {
        StructuredOutputError: fail,
        InvalidOutputError: fail,
        ContentPolicyError: fail,
      }),
    );
  },
);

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
