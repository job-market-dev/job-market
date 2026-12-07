import { rematchCompanies } from '@job-market/companies';
import { Db, companies, vacancies } from '@job-market/db';
import { PinoLoggerLayer } from '@job-market/logger';
import { count, desc, eq } from 'drizzle-orm';
import { Effect, Exit, Layer } from 'effect';

import { asError } from '../src/runtime.ts';
import { describeDatabase, loadScriptEnv, ruNumber } from './script-env.ts';

const env = loadScriptEnv();
console.log(describeDatabase(env));

const largestCompanies = Effect.fn('largestCompanies')(function* () {
  const db = yield* Db;
  return yield* db
    .select({ id: companies.id, name: companies.name, value: count() })
    .from(vacancies)
    .innerJoin(companies, eq(companies.id, vacancies.companyId))
    .groupBy(companies.id)
    .orderBy(desc(count()))
    .limit(20);
});

const program = Effect.gen(function* () {
  const summary = yield* rematchCompanies();
  console.log(
    [
      `обработано ${ruNumber(summary.processed)}`,
      `изменено ${ruNumber(summary.changed)}`,
      `создано компаний ${ruNumber(summary.created)}`,
      `без компании ${ruNumber(summary.withoutCompany)}`,
    ].join(' · '),
  );
  for (const row of yield* largestCompanies())
    console.log(`  ${ruNumber(row.value)}  ${row.name}  ${row.id}`);
});

const exit = await Effect.runPromiseExit(
  program.pipe(Effect.provide(Layer.mergeAll(Db.layer, PinoLoggerLayer))),
);
if (Exit.isFailure(exit)) {
  console.error(asError(exit.cause));
  process.exit(1);
}
