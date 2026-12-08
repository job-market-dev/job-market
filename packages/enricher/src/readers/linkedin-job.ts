import { ActorOutputError, Apify } from '@job-market/apify';
import { Array, Effect, Result, Schema } from 'effect';

import { ReadError } from '../read-error.ts';
import { ACTOR_WAIT_SECS } from '../reader.ts';
import type { Reader } from '../reader.ts';
import { linkedinPath } from './linkedin-url.ts';

export const LINKEDIN_JOB_ACTOR_ID = 'apimaestro~linkedin-job-detail';

const MAX_JOB_IDS = 100;

const JOB_RUNS_AT_ONCE = 2;

const LINKEDIN_JOB_READER = 'linkedin-job';

const JOB_PATH = /^\/jobs\/view\/(?:[^/]*\D)?(\d+)\/?$/u;

const optionalText = Schema.optionalKey(Schema.NullOr(Schema.String));

const JobItemSchema = Schema.Struct({
  job_info: Schema.Struct({
    job_posting_id: Schema.Number,
    title: optionalText,
    description: optionalText,
    location: optionalText,
  }),
  company_info: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ name: optionalText })),
  ),
});

type JobItem = typeof JobItemSchema.Type;

const decodeJobItem = Schema.decodeUnknownResult(JobItemSchema);

function jobBody(item: JobItem): string | null {
  const description = item.job_info.description?.trim() ?? '';
  if (description === '') return null;
  const heading = [
    item.job_info.title,
    item.company_info?.name,
    item.job_info.location,
  ]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part !== '')
    .join(' · ');
  return heading === '' ? description : `${heading}\n${description}`;
}

export function parseJobUrl(url: string): string | null {
  const path = linkedinPath(url);
  return path === null ? null : (JOB_PATH.exec(path)?.[1] ?? null);
}

export const linkedinJobReader = Effect.gen(function* () {
  const apify = yield* Apify;
  const fetch = Effect.fn('LinkedinJobReader.fetch')(function* (
    ids: readonly string[],
  ) {
    const runs = yield* Effect.forEach(
      Array.chunksOf(ids, MAX_JOB_IDS),
      (chunk) =>
        apify
          .runActor(
            LINKEDIN_JOB_ACTOR_ID,
            { job_id: chunk },
            { waitSecs: ACTOR_WAIT_SECS },
          )
          .pipe(
            Effect.mapError(
              (cause) => new ReadError({ reader: LINKEDIN_JOB_READER, cause }),
            ),
          ),
      { concurrency: JOB_RUNS_AT_ONCE },
    );

    const wanted = new Set(ids);
    const bodies = new Map<string, string>();
    for (const run of runs) {
      for (const [index, item] of run.items.entries()) {
        const decoded = decodeJobItem(item);
        if (Result.isFailure(decoded)) {
          return yield* new ReadError({
            reader: LINKEDIN_JOB_READER,
            cause: new ActorOutputError({
              index,
              runId: run.runId,
              cause: decoded.failure,
            }),
          });
        }
        const id = String(decoded.success.job_info.job_posting_id);
        const body = jobBody(decoded.success);
        if (wanted.has(id) && body !== null) bodies.set(id, body);
      }
    }
    return bodies;
  });

  return {
    kind: LINKEDIN_JOB_READER,
    label: 'Вакансия LinkedIn',
    parseUrl: parseJobUrl,
    fetch,
  } satisfies Reader;
});
