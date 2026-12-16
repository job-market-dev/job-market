import type { InferSelectModel } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';

export type TableDescription = {
  readonly table: PgTable;
  readonly description: string;
  readonly columns: Readonly<Record<string, string>>;
  readonly constraints: Readonly<Record<string, string>>;
};

type TableDescriptionInput<TTable extends PgTable> = {
  readonly table: string;
  readonly columns: {
    readonly [Key in keyof InferSelectModel<TTable>]-?: string;
  };
  readonly constraints?: Readonly<Record<string, string>>;
};

export function describeTable<TTable extends PgTable>(
  table: TTable,
  input: TableDescriptionInput<TTable>,
): TableDescription {
  return {
    table,
    description: input.table,
    columns: input.columns,
    constraints: input.constraints ?? {},
  };
}
