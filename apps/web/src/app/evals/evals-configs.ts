import { Db, evalConfigs } from '@job-market/database';
import type { EvalConfig, NewEvalConfig } from '@job-market/database';
import { asc, eq, inArray } from 'drizzle-orm';
import { Effect } from 'effect';

export type { EvalConfig } from '@job-market/database';

export const listEvalConfigs = Effect.fn('listEvalConfigs')(function* () {
  const db = yield* Db;
  return yield* db
    .select()
    .from(evalConfigs)
    .orderBy(asc(evalConfigs.createdAt));
});

export const findEvalConfig = Effect.fn('findEvalConfig')(function* (
  name: string,
) {
  const db = yield* Db;
  const [config] = yield* db
    .select()
    .from(evalConfigs)
    .where(eq(evalConfigs.name, name));
  return config;
});

export const loadEvalConfigsByName = Effect.fn('loadEvalConfigsByName')(
  function* (names: readonly string[]) {
    const db = yield* Db;
    return yield* db
      .select()
      .from(evalConfigs)
      .where(inArray(evalConfigs.name, [...names]));
  },
);

export const insertEvalConfig = Effect.fn('insertEvalConfig')(function* (
  config: NewEvalConfig,
) {
  const db = yield* Db;
  yield* db.insert(evalConfigs).values(config);
});

export function workflowConfigOf(config: EvalConfig) {
  return {
    name: config.name,
    description: config.description,
    model: config.model,
    effort: config.effort,
    agents_md_root: config.agentsMdRoot,
    agents_md_packages: config.agentsMdPackages,
    skills: config.skills,
    allowed_tools: config.allowedTools,
    prompt: config.prompt,
  };
}
