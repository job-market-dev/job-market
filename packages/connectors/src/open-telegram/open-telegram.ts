import { Effect } from 'effect';

import { readLinks } from '../link-reading.ts';
import { makeConnector } from '../make-connector.ts';
import { classifyAndExtract } from '../process.ts';
import { readChannel, telegramSchemas } from './read-channel.ts';

export const makeOpenTelegram = makeConnector(
  'open-telegram',
  telegramSchemas,
  (source, deadline) =>
    readChannel(source, deadline).pipe(
      Effect.flatMap((read) => readLinks(read, deadline)),
    ),
  classifyAndExtract,
);
