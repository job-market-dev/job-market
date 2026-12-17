import {
  createLoader,
  createSerializer,
  parseAsInteger,
  parseAsString,
} from 'nuqs/server';

const countryParsers = {
  page: parseAsInteger.withDefault(1),
  city: parseAsString.withDefault(''),
};

export const loadCountrySearch = createLoader(countryParsers);

export const serializeCountrySearch = createSerializer(countryParsers);
