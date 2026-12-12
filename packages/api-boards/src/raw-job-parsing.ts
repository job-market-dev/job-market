import { Db } from '@job-market/database';
import { saveVacancy } from '@job-market/vacancies';
import { Cause, Effect, Result } from 'effect';

import type { ExtractionError } from './extraction-error.ts';
import { RawJobExtractor } from './raw-job-extractor.ts';
import { linkRawJob, listPendingRawJobs, markRawJobFailed } from './raw-job.ts';
import type { ClaimedRawJob, RawJobAlreadyParsed } from './raw-job.ts';
import { vacancyDraftOf } from './vacancy-draft.ts';

const RAW_JOBS_PER_RUN = 20;
const PARSE_CONCURRENCY = 5;

type RawJobOutcome = 'done' | 'failed' | 'skipped';

export type RawJobParsingRun = {
  readonly done: number;
  readonly failed: number;
  readonly skipped: number;
};

function lastErrorOf(error: ExtractionError): string {
  const message = error.cause instanceof Error ? error.cause.message : '';
  return message === '' ? Cause.pretty(Cause.fail(error.cause)) : message;
}

const recordExtractionFailure = Effect.fn('recordExtractionFailure')(function* (
  error: ExtractionError,
) {
  yield* Effect.logWarning('API raw job parse failed', Cause.fail(error)).pipe(
    Effect.annotateLogs({ rawJobId: error.rawJobId }),
  );
  const marked = yield* markRawJobFailed(error.rawJobId, lastErrorOf(error));
  const outcome: RawJobOutcome = marked ? 'failed' : 'skipped';
  return outcome;
});

const saveAndLinkVacancy = Effect.fn('saveAndLinkVacancy')(function* (
  rawJob: ClaimedRawJob,
  answer: Parameters<typeof vacancyDraftOf>[1],
) {
  const db = yield* Db;
  const outcome: RawJobOutcome = yield* db
    .transaction(() =>
      Effect.gen(function* () {
        const vacancyId = yield* saveVacancy(vacancyDraftOf(rawJob, answer));
        yield* linkRawJob(rawJob.id, vacancyId);
        return 'done' as const;
      }),
    )
    .pipe(
      Effect.catchTag('RawJobAlreadyParsed', (error: RawJobAlreadyParsed) =>
        Effect.logInfo('API raw job already parsed').pipe(
          Effect.annotateLogs({ rawJobId: error.rawJobId }),
          Effect.as('skipped' as const),
        ),
      ),
    );
  return outcome;
});

const parseRawJob = Effect.fn('parseRawJob')(function* (rawJob: ClaimedRawJob) {
  const extractor = yield* RawJobExtractor;
  const answer = yield* Effect.result(extractor.extract(rawJob));
  if (Result.isFailure(answer))
    return yield* recordExtractionFailure(answer.failure);
  return yield* saveAndLinkVacancy(rawJob, answer.success);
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
