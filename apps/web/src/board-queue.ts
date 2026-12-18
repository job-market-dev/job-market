import { Boards } from '@job-market/boards';
import { Layer } from 'effect';

import { sendToQueue } from './vercel-queue.ts';

const POLL_BOARD_TOPIC = 'poll-board';

export const boardQueueLayer = Layer.succeed(
  Boards.BoardQueue,
  Boards.BoardQueue.of({
    send: (boardId, dueAt) =>
      sendToQueue(
        POLL_BOARD_TOPIC,
        { boardId },
        `${boardId}:${dueAt.toISOString()}`,
      ),
  }),
);
