import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  snakeCase,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import {
  EVAL_RUN_STATUSES,
  EVAL_TRIAL_STATUSES,
  EVAL_VERDICTS,
} from '../../values.ts';
import { sqlTextList } from '../columns/sql-text-list.ts';

export const evals = snakeCase.schema('evals');

export const evalConfigs = evals.table(
  'configs',
  {
    name: text().primaryKey(),
    description: text().notNull().default(''),
    settings: jsonb().$type<unknown>().notNull(),
    basedOn: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    archivedAt: timestamp({ withTimezone: true }),
  },
  () => [
    check('configs_name_check', sql`"name" ~ '^[a-z0-9][a-z0-9-]{0,62}$'`),
  ],
);

export type EvalConfig = typeof evalConfigs.$inferSelect;
export type NewEvalConfig = typeof evalConfigs.$inferInsert;

export const evalRuns = evals.table(
  'runs',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    goal: text().notNull().default(''),
    status: text({ enum: EVAL_RUN_STATUSES }).notNull().default('queued'),
    tasks: text().array().notNull(),
    repeats: integer().notNull(),
    configs: jsonb().$type<unknown>().notNull(),
    baselineConfig: text(),
    githubRunUrl: text(),
    error: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    check(
      'runs_status_check',
      sql`"status" IN (${sqlTextList(EVAL_RUN_STATUSES)})`,
    ),
    check('runs_repeats_check', sql`"repeats" BETWEEN 1 AND 10`),
    index('runs_status_index').on(table.status),
  ],
);

export type EvalRun = typeof evalRuns.$inferSelect;
export type NewEvalRun = typeof evalRuns.$inferInsert;

export const evalRunTasks = evals.table(
  'run_tasks',
  {
    runId: integer()
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    task: text().notNull(),
    issue: integer().notNull(),
    title: text().notNull(),
    instruction: text().notNull(),
    baseSha: text().notNull(),
    referenceSha: text().notNull(),
    referenceFiles: jsonb().$type<unknown>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.runId, table.task] })],
);

export type EvalRunTask = typeof evalRunTasks.$inferSelect;
export type NewEvalRunTask = typeof evalRunTasks.$inferInsert;

export const evalTrials = evals.table(
  'trials',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    runId: integer()
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    task: text().notNull(),
    config: text().notNull(),
    repeat: integer().notNull(),
    status: text({ enum: EVAL_TRIAL_STATUSES }).notNull().default('queued'),
    verdict: text({ enum: EVAL_VERDICTS }),
    result: jsonb().$type<unknown>(),
    files: jsonb().$type<unknown>(),
    log: jsonb().$type<unknown>(),
    outputs: jsonb().$type<unknown>(),
    jobUrl: text(),
    startedAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    unique('trials_run_id_task_config_repeat_unique').on(
      table.runId,
      table.task,
      table.config,
      table.repeat,
    ),
    check(
      'trials_status_check',
      sql`"status" IN (${sqlTextList(EVAL_TRIAL_STATUSES)})`,
    ),
    check(
      'trials_verdict_check',
      sql`"verdict" IS NULL OR "verdict" IN (${sqlTextList(EVAL_VERDICTS)})`,
    ),
    check(
      'trials_verdict_when_done_check',
      sql`("status" = 'done') = ("verdict" IS NOT NULL)`,
    ),
  ],
);

export type EvalTrial = typeof evalTrials.$inferSelect;
export type NewEvalTrial = typeof evalTrials.$inferInsert;
