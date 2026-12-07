import { Context, Duration, Effect, Layer, Schema } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientResponse } from 'effect/http';

import {
  nullishString,
  offsetMomentSchema,
  trimmedOrNull,
} from '../job-board/board-fields.ts';
import { GreenhouseRequestError } from './greenhouse-request-error.ts';

const BASE_URL = 'https://boards-api.greenhouse.io';
const REQUEST_TIMEOUT = Duration.seconds(30);

export type GreenhouseJob = {
  readonly id: number;
  readonly title: string;
  readonly absoluteUrl: string;
  readonly content: string;
  readonly updatedAt: string;
  readonly firstPublished: string | null;
  readonly companyName: string | null;
  readonly location: string | null;
  readonly departments: readonly string[];
  readonly offices: readonly string[];
  readonly requisitionId: string | null;
  readonly language: string | null;
};

const namedList = Schema.optional(
  Schema.NullOr(Schema.Array(Schema.Struct({ name: Schema.String }))),
);

const boardJobSchema = Schema.Struct({
  id: Schema.Int,
  title: Schema.String,
  absolute_url: Schema.String,
  content: nullishString,
  updated_at: offsetMomentSchema,
  first_published: Schema.optional(Schema.NullOr(offsetMomentSchema)),
  company_name: nullishString,
  location: Schema.optional(
    Schema.NullOr(Schema.Struct({ name: nullishString })),
  ),
  departments: namedList,
  offices: namedList,
  requisition_id: nullishString,
  language: nullishString,
});

type BoardJob = typeof boardJobSchema.Type;

const boardResponseSchema = Schema.Struct({
  jobs: Schema.Array(boardJobSchema),
});

const names = (items: BoardJob['departments']): readonly string[] =>
  (items ?? []).map((item) => item.name.trim()).filter((name) => name !== '');

function toJob(job: BoardJob): GreenhouseJob {
  return {
    id: job.id,
    title: job.title,
    absoluteUrl: job.absolute_url,
    content: job.content ?? '',
    updatedAt: job.updated_at,
    firstPublished: job.first_published ?? null,
    companyName: trimmedOrNull(job.company_name),
    location: trimmedOrNull(job.location?.name),
    departments: names(job.departments),
    offices: names(job.offices),
    requisitionId: trimmedOrNull(job.requisition_id),
    language: trimmedOrNull(job.language),
  };
}

export type GreenhouseBoardsShape = {
  readonly fetchJobs: (
    board: string,
  ) => Effect.Effect<readonly GreenhouseJob[], GreenhouseRequestError>;
};

export class GreenhouseBoards extends Context.Service<
  GreenhouseBoards,
  GreenhouseBoardsShape
>()('@job-market/connectors/GreenhouseBoards', {
  make: Effect.gen(function* () {
    const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
    return {
      fetchJobs: Effect.fn('GreenhouseBoards.fetchJobs')(function* (
        board: string,
      ) {
        return yield* client
          .get(`${BASE_URL}/v1/boards/${encodeURIComponent(board)}/jobs`, {
            urlParams: { content: 'true' },
            acceptJson: true,
          })
          .pipe(
            Effect.flatMap(
              HttpClientResponse.schemaBodyJson(boardResponseSchema),
            ),
            Effect.timeout(REQUEST_TIMEOUT),
            Effect.map((response) => response.jobs.map((job) => toJob(job))),
            Effect.mapError(
              (cause) => new GreenhouseRequestError({ board, cause }),
            ),
          );
      }),
    };
  }),
}) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
