import { migrateDatabase } from '@job-market/database/migrate';
import { Effect, Redacted } from 'effect';

import { describeDatabase, loadScriptEnv, readEnv } from './script-env.ts';

const env = loadScriptEnv();
const databaseUrl = readEnv('DATABASE_URL_UNPOOLED') ?? env.databaseUrl;

console.log(describeDatabase({ mode: env.mode, databaseUrl }));
await Effect.runPromise(migrateDatabase(Redacted.make(databaseUrl)));
console.log('Migrations applied');
