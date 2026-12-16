import { BOARD_PROVIDERS } from '@job-market/database/values';
import { Schema } from 'effect';

export class BoardFetchError extends Schema.TaggedError<BoardFetchError>()(
  'BoardFetchError',
  {
    provider: Schema.Literals(BOARD_PROVIDERS),
    url: Schema.String,
    cause: Schema.Defect(),
  },
) {}
