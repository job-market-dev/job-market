import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  snakeCase,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import { EVAL_CONFIG_SOURCES } from '../../values.ts';
import { sqlTextList } from '../columns/sql-text-list.ts';

export const evalConfigs = snakeCase.table(
  'eval_configs',
  {
    name: text().primaryKey(),
    description: text().notNull(),
    model: text().notNull(),
    effort: text(),
    agentsMdRoot: text({ enum: EVAL_CONFIG_SOURCES }).notNull(),
    agentsMdPackages: text({ enum: EVAL_CONFIG_SOURCES }).notNull(),
    skills: text({ enum: EVAL_CONFIG_SOURCES }).notNull(),
    allowedTools: text().array().notNull(),
    prompt: text().notNull(),
    basedOn: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'eval_configs_based_on_fkey',
      columns: [table.basedOn],
      foreignColumns: [table.name],
    }).onDelete('restrict'),
    check('eval_configs_name_check', sql`"name" ~ '^[a-z0-9][a-z0-9-]*$'`),
    check(
      'eval_configs_sources_check',
      sql`"agents_md_root" IN (${sqlTextList(EVAL_CONFIG_SOURCES)}) AND "agents_md_packages" IN (${sqlTextList(EVAL_CONFIG_SOURCES)}) AND "skills" IN (${sqlTextList(EVAL_CONFIG_SOURCES)})`,
    ),
    check(
      'eval_configs_prompt_check',
      sql`"prompt" LIKE '%{{issue}}%' AND "prompt" LIKE '%{{instruction}}%'`,
    ),
    check(
      'eval_configs_allowed_tools_check',
      sql`cardinality("allowed_tools") > 0`,
    ),
  ],
);

export type EvalConfigRow = typeof evalConfigs.$inferSelect;
export type NewEvalConfigRow = typeof evalConfigs.$inferInsert;
