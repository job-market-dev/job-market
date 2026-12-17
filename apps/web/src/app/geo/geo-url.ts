import {
  createLoader,
  createSerializer,
  parseAsString,
  parseAsStringLiteral,
} from 'nuqs/server';

import { CONTINENTS } from './ui.tsx';

const geoParsers = {
  q: parseAsString.withDefault(''),
  continent: parseAsStringLiteral(Object.keys(CONTINENTS)),
};

export const loadGeoSearch = createLoader(geoParsers);

export const serializeGeoSearch = createSerializer(geoParsers);
