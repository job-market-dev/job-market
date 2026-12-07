import { Effect, Schema } from 'effect';

import type { ParsedPublication, SourceRead } from '../contract.ts';
import type { DecodedSource } from '../decode-source.ts';
import { boardCursorSchema, selectFresh } from '../job-board/poll.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import { GreenhouseBoards } from './greenhouse-boards.ts';
import type { GreenhouseJob } from './greenhouse-boards.ts';
import { jobContent } from './job-content.ts';

const BOARD_TOKEN = /^[A-Za-z0-9_-]+$/u;

const greenhouseConfigSchema = Schema.Struct({
  board: Schema.optionalKey(Schema.String.check(Schema.isPattern(BOARD_TOKEN))),
});

export type GreenhouseConfig = typeof greenhouseConfigSchema.Type;

export const greenhouseSchemas = {
  config: greenhouseConfigSchema,
  cursor: boardCursorSchema,
};

type GreenhouseSource = DecodedSource<GreenhouseConfig, BoardCursor>;

const publishedAt = (job: GreenhouseJob): Date =>
  new Date(job.firstPublished ?? job.updatedAt);

function toPublication(board: string, job: GreenhouseJob): ParsedPublication {
  return {
    externalId: `${board}/${String(job.id)}`,
    url: job.absoluteUrl,
    content: jobContent(job),
    publishedAt: publishedAt(job),
    author:
      job.companyName === null
        ? null
        : {
            externalId: board,
            name: job.companyName,
            url: `https://job-boards.greenhouse.io/${board}`,
            headline: null,
          },
    payload: {
      title: job.title,
      location: job.location,
      departments: job.departments,
      offices: job.offices,
      requisitionId: job.requisitionId,
      updatedAt: job.updatedAt,
      language: job.language,
    },
  };
}

export const readBoard = Effect.fn('Greenhouse.readBoard')(function* (
  source: GreenhouseSource,
) {
  const boards = yield* GreenhouseBoards;
  const board = source.config.board ?? source.key;
  const jobs = yield* boards.fetchJobs(board);
  const { fresh, cursor } = selectFresh(jobs, source.cursor, publishedAt);
  return {
    publications: fresh.map((job) => toPublication(board, job)),
    cursor,
  } satisfies SourceRead<BoardCursor>;
});
