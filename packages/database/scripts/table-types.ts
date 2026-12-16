import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { PgTable } from 'drizzle-orm/pg-core';

import * as schema from '../src/schema/index.ts';

export type TableTypes = {
  readonly select: string;
  readonly insert: string;
};

const SCHEMA_DIR = join(import.meta.dirname, '../src/schema');
const TABLE_TYPE =
  /export type (\w+) = typeof (\w+)\.\$infer(Select|Insert);/gu;

function schemaSources(dir: string): readonly string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return schemaSources(path);
    return entry.name.endsWith('.ts') ? [readFileSync(path, 'utf8')] : [];
  });
}

export function tableTypesByExport(): ReadonlyMap<string, Partial<TableTypes>> {
  const types = new Map<string, Partial<TableTypes>>();
  for (const source of schemaSources(SCHEMA_DIR)) {
    for (const [, typeName, tableName, kind] of source.matchAll(TABLE_TYPE)) {
      if (typeName === undefined || tableName === undefined) continue;
      const current = types.get(tableName) ?? {};
      types.set(
        tableName,
        kind === 'Select'
          ? { ...current, select: typeName }
          : { ...current, insert: typeName },
      );
    }
  }
  return types;
}

export function tableTypesOf(
  table: PgTable,
  name: string,
  typesByExport: ReadonlyMap<string, Partial<TableTypes>>,
  errors: string[],
): TableTypes {
  const exportName = Object.entries(schema).find(
    ([, value]) => value === table,
  )?.[0];
  const types =
    exportName === undefined ? undefined : typesByExport.get(exportName);
  if (types?.select === undefined || types.insert === undefined) {
    errors.push(
      `${name}: нет типов строки — export type X = typeof ${exportName ?? '<таблица>'}.$inferSelect и NewX = …$inferInsert`,
    );
    return { select: '?', insert: '?' };
  }
  if (types.select.endsWith('Row') || types.insert !== `New${types.select}`) {
    errors.push(
      `${name}: типы строки называются по сущности без Row: X и NewX, сейчас ${types.select} и ${types.insert}`,
    );
  }
  return { select: types.select, insert: types.insert };
}
