import { Effect } from 'effect';

import { runQuery } from './runtime.ts';

await runQuery(
  Effect.logInfo('eval-info-marker').pipe(
    Effect.andThen(Effect.logWarning('eval-warning-marker')),
    Effect.annotateLogs({ module: 'eval-probe' }),
  ),
);
process.exit(0);
