import { Boards } from '@job-market/boards';
import { Effect } from 'effect';

import { runEffect, runtimeFor } from '../src/runtime.ts';
import { describeDatabase, loadScriptEnv, ruNumber } from './script-env.ts';

const env = loadScriptEnv();

const reindexRuntime = runtimeFor(Boards.SearchReindex.layer);

const reindexSearch = Effect.fn('reindexSearch')(function* () {
  const searchReindex = yield* Boards.SearchReindex;
  return yield* searchReindex.run();
});

console.log(describeDatabase(env));
const reindexed = await runEffect(reindexRuntime, reindexSearch(), {
  module: 'script-search-reindex',
  name: 'Search reindex',
  summary: ({ vacancies }) => ({ vacancies }),
});
await reindexRuntime.dispose();
if (reindexed instanceof Error) process.exit(1);
console.log(`Поисковый индекс перестроен: ${ruNumber(reindexed.vacancies)}`);
