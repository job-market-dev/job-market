import { createLoader, parseAsString, parseAsStringLiteral } from 'nuqs/server';

export const TASK_FILTERS = ['all', 'different', 'failed'] as const;

export type TaskFilter = (typeof TASK_FILTERS)[number];

export const runParsers = {
  base: parseAsString,
  show: parseAsStringLiteral(TASK_FILTERS).withDefault('all'),
};

export const loadRunParams = createLoader(runParsers);
