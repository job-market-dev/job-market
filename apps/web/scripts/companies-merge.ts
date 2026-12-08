import { parseArgs } from 'node:util';

import { mergeCompanies } from '@job-market/companies';
import { Db } from '@job-market/db';
import { PinoLoggerLayer } from '@job-market/logger';
import { Effect, Exit, Layer } from 'effect';

import { asError } from '../src/runtime.ts';
import { describeDatabase, loadScriptEnv, ruNumber } from './script-env.ts';

const { values } = parseArgs({
  options: { from: { type: 'string' }, into: { type: 'string' } },
});
if (values.from === undefined || values.into === undefined) {
  console.error(
    'Usage: companies:merge --from <company id> --into <company id>',
  );
  process.exit(1);
}
const COMPANY_ID =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu;
for (const id of [values.from, values.into]) {
  if (!COMPANY_ID.test(id)) {
    console.error(`Not a company id: "${id}"`);
    process.exit(1);
  }
}

const env = loadScriptEnv();
console.log(describeDatabase(env));

const exit = await Effect.runPromiseExit(
  mergeCompanies(values.from, values.into).pipe(
    Effect.provide(Layer.mergeAll(Db.layer, PinoLoggerLayer)),
  ),
);
if (Exit.isFailure(exit)) {
  console.error(`Ошибка: ${asError(exit.cause).message}; ничего не изменено`);
  process.exit(1);
}
const result = exit.value;
console.log(
  `перенесено ключей ${ruNumber(result.keys)}, вакансий ${ruNumber(result.vacancies)}; компания «${result.removed}» удалена`,
);
