import { Db } from '@job-market/database';
import {
  loadOccupationLeaves,
  locatePlaces,
  saveVacancy,
} from '@job-market/vacancies';
import type { LocatedPlaces, OccupationLeaf } from '@job-market/vacancies';
import { Cause, Effect, Result } from 'effect';
import { AiError } from 'effect/ai';

import { RawJobExtractor } from './raw-job-extractor.ts';
import type { ModelVacancyFields } from './raw-job-extractor.ts';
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

function failsOnlyThisRawJob(
  error: AiError.AiError | Cause.TimeoutError,
): boolean {
  return (
    Cause.isTimeoutError(error) ||
    error.reason instanceof AiError.StructuredOutputError ||
    error.reason instanceof AiError.InvalidOutputError ||
    error.reason instanceof AiError.ContentPolicyError
  );
}

const saveVacancyAndLinkRawJob = Effect.fn('saveVacancyAndLinkRawJob')(
  function* (
    rawJob: ClaimedRawJob,
    answer: typeof ModelVacancyFields.Type,
    places: LocatedPlaces,
  ) {
    const vacancyId = yield* saveVacancy(
      vacancyDraftOf(rawJob, answer, places),
    );
    yield* linkRawJob(rawJob.id, vacancyId);
  },
);

const parseRawJob = Effect.fn('parseRawJob')(function* (
  rawJob: ClaimedRawJob,
  occupationLeaves: readonly OccupationLeaf[],
) {
  const extractor = yield* RawJobExtractor;
  const db = yield* Db;

  const answer = yield* Effect.result(
    extractor.extract(rawJob, occupationLeaves),
  );
  if (Result.isFailure(answer)) {
    if (failsOnlyThisRawJob(answer.failure))
      return yield* markRawJobFailed(rawJob.id, answer.failure);
    return yield* answer.failure;
  }

  const places = yield* locatePlaces(answer.success.places);

  return yield* db
    .transaction(() => saveVacancyAndLinkRawJob(rawJob, answer.success, places))
    .pipe(
      Effect.as<RawJobOutcome>('done'),
      Effect.catchTag('RawJobAlreadyParsed', () =>
        Effect.succeed<RawJobOutcome>('skipped'),
      ),
    );
});

export const runRawJobParsing = Effect.fn('runRawJobParsing')(function* () {
  const pending = yield* listPendingRawJobs(RAW_JOBS_PER_RUN);
  const occupationLeaves = yield* loadOccupationLeaves();
  const outcomes = yield* Effect.forEach(
    pending,
    (rawJob) => parseRawJob(rawJob, occupationLeaves),
    { concurrency: PARSE_CONCURRENCY },
  );
  const run: RawJobParsingRun = {
    done: outcomes.filter((outcome) => outcome === 'done').length,
    failed: outcomes.filter((outcome) => outcome === 'failed').length,
    skipped: outcomes.filter((outcome) => outcome === 'skipped').length,
  };
  return run;
});
