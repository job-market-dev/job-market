import { createLoader, createSerializer, parseAsString } from 'nuqs/server';

export const configParsers = {
  from: parseAsString,
  compare: parseAsString,
};

export const loadConfigParams = createLoader(configParsers);

export const serializeConfigParams = createSerializer(configParsers);
