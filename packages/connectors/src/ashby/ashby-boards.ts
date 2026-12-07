import { Context, Duration, Effect, Layer, Schema } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientResponse } from 'effect/http';

import {
  nullishString,
  offsetMomentSchema,
  trimmedOrNull,
} from '../job-board/board-fields.ts';
import { AshbyRequestError } from './ashby-request-error.ts';

const BASE_URL = 'https://api.ashbyhq.com';
const REQUEST_TIMEOUT = Duration.seconds(30);

export type AshbyJob = {
  readonly id: string;
  readonly title: string;
  readonly jobUrl: string;
  readonly descriptionHtml: string;
  readonly publishedAt: string;
  readonly listed: boolean;
  readonly location: string | null;
  readonly secondaryLocations: readonly string[];
  readonly department: string | null;
  readonly team: string | null;
  readonly employmentType: string | null;
  readonly workplaceType: string | null;
  readonly compensation: string | null;
};

const boardJobSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  jobUrl: Schema.String,
  descriptionHtml: nullishString,
  publishedAt: offsetMomentSchema,
  isListed: Schema.optional(Schema.NullOr(Schema.Boolean)),
  location: nullishString,
  secondaryLocations: Schema.optional(
    Schema.NullOr(Schema.Array(Schema.Struct({ location: nullishString }))),
  ),
  department: nullishString,
  team: nullishString,
  employmentType: nullishString,
  workplaceType: nullishString,
  shouldDisplayCompensationOnJobPostings: Schema.optional(
    Schema.NullOr(Schema.Boolean),
  ),
  compensation: Schema.optional(
    Schema.NullOr(Schema.Struct({ compensationTierSummary: nullishString })),
  ),
});

type BoardJob = typeof boardJobSchema.Type;

const boardResponseSchema = Schema.Struct({
  jobs: Schema.Array(boardJobSchema),
});

function toJob(job: BoardJob): AshbyJob {
  return {
    id: job.id,
    title: job.title,
    jobUrl: job.jobUrl,
    descriptionHtml: job.descriptionHtml ?? '',
    publishedAt: job.publishedAt,
    listed: job.isListed !== false,
    location: trimmedOrNull(job.location),
    secondaryLocations: (job.secondaryLocations ?? [])
      .map((item) => trimmedOrNull(item.location))
      .filter((location) => location !== null),
    department: trimmedOrNull(job.department),
    team: trimmedOrNull(job.team),
    employmentType: trimmedOrNull(job.employmentType),
    workplaceType: trimmedOrNull(job.workplaceType),
    compensation:
      job.shouldDisplayCompensationOnJobPostings === true
        ? trimmedOrNull(job.compensation?.compensationTierSummary)
        : null,
  };
}

export type AshbyBoardsShape = {
  readonly fetchJobs: (
    board: string,
  ) => Effect.Effect<readonly AshbyJob[], AshbyRequestError>;
};

export class AshbyBoards extends Context.Service<
  AshbyBoards,
  AshbyBoardsShape
>()('@job-market/connectors/AshbyBoards', {
  make: Effect.gen(function* () {
    const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
    return {
      fetchJobs: Effect.fn('AshbyBoards.fetchJobs')(function* (board: string) {
        return yield* client
          .get(
            `${BASE_URL}/posting-api/job-board/${encodeURIComponent(board)}`,
            { urlParams: { includeCompensation: 'true' }, acceptJson: true },
          )
          .pipe(
            Effect.flatMap(
              HttpClientResponse.schemaBodyJson(boardResponseSchema),
            ),
            Effect.timeout(REQUEST_TIMEOUT),
            Effect.map((response) => response.jobs.map((job) => toJob(job))),
            Effect.mapError((cause) => new AshbyRequestError({ board, cause })),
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
