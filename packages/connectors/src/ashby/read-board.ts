import { Effect, Schema } from 'effect';

import type { ParsedPublication, SourceRead } from '../contract.ts';
import type { DecodedSource } from '../decode-source.ts';
import { boardCursorSchema, selectFresh } from '../job-board/poll.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import { AshbyBoards } from './ashby-boards.ts';
import type { AshbyJob } from './ashby-boards.ts';
import { jobContent } from './job-content.ts';

const BOARD_ADDRESS = /^[A-Za-z0-9._-]+$/u;

const ashbyConfigSchema = Schema.Struct({
  company: Schema.Trim.check(Schema.isMinLength(1)),
  board: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(BOARD_ADDRESS)),
  ),
});

export type AshbyConfig = typeof ashbyConfigSchema.Type;

export const ashbySchemas = {
  config: ashbyConfigSchema,
  cursor: boardCursorSchema,
};

type AshbySource = DecodedSource<AshbyConfig, BoardCursor>;

const publishedAt = (job: AshbyJob): Date => new Date(job.publishedAt);

function toPublication(
  id: string,
  company: string,
  job: AshbyJob,
): ParsedPublication {
  return {
    externalId: `${id}/${job.id}`,
    url: job.jobUrl,
    content: jobContent(job),
    publishedAt: publishedAt(job),
    author: {
      externalId: id,
      name: company,
      url: `https://jobs.ashbyhq.com/${id}`,
      headline: null,
    },
    payload: {
      title: job.title,
      location: job.location,
      secondaryLocations: job.secondaryLocations,
      department: job.department,
      team: job.team,
      employmentType: job.employmentType,
      workplaceType: job.workplaceType,
      compensation: job.compensation,
    },
  };
}

export const readBoard = Effect.fn('Ashby.readBoard')(function* (
  source: AshbySource,
) {
  const boards = yield* AshbyBoards;
  const board = source.config.board ?? source.key;
  const jobs = yield* boards.fetchJobs(board);
  const listed = jobs.filter((job) => job.listed);
  const { fresh, cursor } = selectFresh(listed, source.cursor, publishedAt);
  const id = board.toLowerCase();
  return {
    publications: fresh.map((job) =>
      toPublication(id, source.config.company, job),
    ),
    cursor,
  } satisfies SourceRead<BoardCursor>;
});
