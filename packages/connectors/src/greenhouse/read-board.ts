import { Effect } from 'effect';

import type { ParsedPublication, SourceRead } from '../contract.ts';
import { selectFresh } from '../job-board/poll.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import { GreenhouseBoards } from './greenhouse-boards.ts';
import type { GreenhouseJob } from './greenhouse-boards.ts';
import { jobContent } from './job-content.ts';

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

export const makeBoardReader = Effect.gen(function* () {
  const boards = yield* GreenhouseBoards;
  return Effect.fn('Greenhouse.readBoard')(function* (
    board: string,
    cursor: BoardCursor | null,
  ) {
    const jobs = yield* boards.fetchJobs(board);
    const fresh = selectFresh(jobs, cursor, publishedAt);
    return {
      publications: fresh.fresh.map((job) => toPublication(board, job)),
      cursor: fresh.cursor,
    } satisfies SourceRead;
  });
});
