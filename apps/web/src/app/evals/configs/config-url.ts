import { createLoader, parseAsString } from 'nuqs/server';

export const configParsers = {
  from: parseAsString,
  compare: parseAsString,
};

export const loadConfigParams = createLoader(configParsers);
