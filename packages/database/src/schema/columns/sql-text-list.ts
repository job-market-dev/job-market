import { sql } from 'drizzle-orm';

export const sqlTextList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));
