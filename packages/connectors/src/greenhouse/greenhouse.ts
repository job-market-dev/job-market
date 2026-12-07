import { makeConnector } from '../make-connector.ts';
import { extractOnly } from '../process.ts';
import { greenhouseSchemas, readBoard } from './read-board.ts';

export const makeGreenhouse = makeConnector(
  'greenhouse',
  greenhouseSchemas,
  readBoard,
  extractOnly,
);
