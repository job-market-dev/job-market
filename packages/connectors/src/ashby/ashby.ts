import { makeConnector } from '../make-connector.ts';
import { extractOnly } from '../process.ts';
import { ashbySchemas, readBoard } from './read-board.ts';

export const makeAshby = makeConnector(
  'ashby',
  ashbySchemas,
  readBoard,
  extractOnly,
);
