import { createSerializer, parseAsInteger } from 'nuqs/server';

export const serializePage = createSerializer({
  page: parseAsInteger.withDefault(1),
});
