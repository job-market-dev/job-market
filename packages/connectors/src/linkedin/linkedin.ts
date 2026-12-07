import { Effect } from 'effect';

import { readLinks } from '../link-reading.ts';
import { makeConnector } from '../make-connector.ts';
import { classifyAndExtract } from '../process.ts';
import { linkedinSchemas, readSearch } from './read-search.ts';

export const makeLinkedin = makeConnector(
  'linkedin',
  linkedinSchemas,
  (source, deadline) =>
    readSearch(source, deadline).pipe(
      Effect.flatMap((read) => readLinks(read, deadline)),
    ),
  classifyAndExtract,
);
