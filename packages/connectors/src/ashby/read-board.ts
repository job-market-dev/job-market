import { Effect, Schema } from 'effect';

import type { ParsedPublication, SourceRead } from '../contract.ts';
import { selectFresh } from '../job-board/poll.ts';
import type { BoardCursor } from '../job-board/poll.ts';
import { AshbyBoards } from './ashby-boards.ts';
import type { AshbyJob } from './ashby-boards.ts';
import { jobContent } from './job-content.ts';

export const ashbyConfigSchema = Schema.Struct({
  company: Schema.Trim.check(Schema.isMinLength(1)),
});

export type AshbyConfig = typeof ashbyConfigSchema.Type;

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

export const makeBoardReader = Effect.gen(function* () {
  const boards = yield* AshbyBoards;
  return Effect.fn('Ashby.readBoard')(function* (
    board: string,
    config: AshbyConfig,
    cursor: BoardCursor | null,
  ) {
    const jobs = yield* boards.fetchJobs(board);
    const listed = jobs.filter((job) => job.listed);
    const fresh = selectFresh(listed, cursor, publishedAt);
    const id = board.toLowerCase();
    return {
      publications: fresh.fresh.map((job) =>
        toPublication(id, config.company, job),
      ),
      cursor: fresh.cursor,
    } satisfies SourceRead;
  });
});
