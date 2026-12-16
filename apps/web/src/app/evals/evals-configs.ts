import { Db, evalConfigs } from '@job-market/database';
import type { EvalConfig, NewEvalConfig } from '@job-market/database';
import { asc, eq, inArray } from 'drizzle-orm';
import { Context, Effect, Layer } from 'effect';

export type { EvalConfig } from '@job-market/database';

export class EvalConfigs extends Context.Service<EvalConfigs>()(
  '@job-market/web/EvalConfigs',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;

      const list = Effect.fn('EvalConfigs.list')(function* () {
        return yield* db
          .select()
          .from(evalConfigs)
          .orderBy(asc(evalConfigs.createdAt));
      });

      const byName = Effect.fn('EvalConfigs.byName')(function* (name: string) {
        const [config] = yield* db
          .select()
          .from(evalConfigs)
          .where(eq(evalConfigs.name, name));
        return config;
      });

      const byNames = Effect.fn('EvalConfigs.byNames')(function* (
        names: readonly string[],
      ) {
        return yield* db
          .select()
          .from(evalConfigs)
          .where(inArray(evalConfigs.name, [...names]));
      });

      const insert = Effect.fn('EvalConfigs.insert')(function* (
        config: NewEvalConfig,
      ) {
        yield* db.insert(evalConfigs).values(config);
      });

      return { list, byName, byNames, insert };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(Db.layer),
  );
}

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
