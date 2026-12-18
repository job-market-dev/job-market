import {
  createLoader,
  createParser,
  parseAsBoolean,
  parseAsStringLiteral,
} from 'nuqs/server';

import { parseVersion, versionKey } from './diff-versions.ts';

export const TRIAL_TABS = [
  'diff',
  'judge',
  'checks',
  'log',
  'task',
  'config',
] as const;

export type TrialTab = (typeof TRIAL_TABS)[number];

export const DIFF_VIEWS = ['split', 'unified'] as const;

export type DiffViewMode = (typeof DIFF_VIEWS)[number];

const parseAsVersion = createParser({
  parse: parseVersion,
  serialize: versionKey,
});

export const trialParsers = {
  tab: parseAsStringLiteral(TRIAL_TABS).withDefault('diff'),
  left: parseAsVersion,
  right: parseAsVersion,
  view: parseAsStringLiteral(DIFF_VIEWS).withDefault('split'),
  same: parseAsBoolean.withDefault(false),
};

export const loadTrialParams = createLoader(trialParsers);
