import { SQL, getTableColumns, is } from 'drizzle-orm';
import { PgDialect, PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import type { ForeignKey, IndexedColumn, PgColumn } from 'drizzle-orm/pg-core';

import type { TableDescription } from '../src/describe-table.ts';
import { tableDescriptions } from '../src/schema/descriptions.ts';
import * as schema from '../src/schema/index.ts';
import {
  type TableTypes,
  tableTypesByExport,
  tableTypesOf,
} from './table-types.ts';

type TableConfig = ReturnType<typeof getTableConfig>;

type Constraint = {
  readonly kind: 'UNIQUE' | 'CHECK' | 'INDEX' | 'UNIQUE INDEX';
  readonly name: string;
  readonly condition: string;
};

type DocumentedTable = {
  readonly schemaName: string;
  readonly qualifiedName: string;
  readonly entityName: string;
  readonly config: TableConfig;
  readonly description: TableDescription;
  readonly columnDescriptions: ReadonlyMap<string, string>;
  readonly constraints: readonly Constraint[];
  readonly types: TableTypes;
};

const PUBLIC_SCHEMA = 'public';
const SHORT_TYPES: Readonly<Record<string, string>> = {
  'timestamp with time zone': 'timestamptz',
  'double precision': 'float8',
};

const dialect = new PgDialect();

function sqlText(value: SQL): string {
  return dialect.sqlToQuery(value).sql;
}

function schemaOf(config: TableConfig): string {
  return config.schema ?? PUBLIC_SCHEMA;
}

function qualifiedNameOf(config: TableConfig): string {
  const schemaName = schemaOf(config);
  return schemaName === PUBLIC_SCHEMA
    ? config.name
    : `${schemaName}.${config.name}`;
}

function entityNameOf(config: TableConfig): string {
  return qualifiedNameOf(config).replaceAll('.', '_');
}

function columnList(columns: readonly PgColumn[]): string {
  return columns.map((column) => column.name).join(', ');
}

function isIndexedColumn(
  column: Partial<IndexedColumn | SQL>,
): column is Partial<IndexedColumn> {
  return !is(column, SQL);
}

function indexCondition(index: TableConfig['indexes'][number]): string {
  const { config } = index;
  const columns = config.columns.map((column) => {
    if (is(column, SQL)) return sqlText(column);
    if (!isIndexedColumn(column)) {
      throw new Error(`Столбец индекса ${config.name ?? ''} не разобрать`);
    }
    const { name, indexConfig } = column;
    const opClass =
      indexConfig?.opClass === undefined ? '' : ` ${indexConfig.opClass}`;
    const order = indexConfig?.order === 'desc' ? ' DESC' : '';
    return `${name ?? ''}${opClass}${order}`;
  });
  const method =
    config.method === undefined || config.method === 'btree'
      ? ''
      : `${config.method.toUpperCase()} `;
  const where =
    config.where === undefined ? '' : ` WHERE ${sqlText(config.where)}`;
  return `${method}(${columns.join(', ')})${where}`;
}

function constraintsOf(config: TableConfig): readonly Constraint[] {
  const columnUniques = config.columns.flatMap((column): Constraint[] =>
    column.isUnique
      ? [
          {
            kind: 'UNIQUE',
            name: column.uniqueName ?? '',
            condition: `(${column.name})`,
          },
        ]
      : [],
  );
  const tableUniques = config.uniqueConstraints.map((unique): Constraint => ({
    kind: 'UNIQUE',
    name: unique.getName() ?? '',
    condition: `(${columnList(unique.columns)})${unique.nullsNotDistinct ? ' NULLS NOT DISTINCT' : ''}`,
  }));
  const checks = config.checks.map((check): Constraint => ({
    kind: 'CHECK',
    name: check.name,
    condition: sqlText(check.value),
  }));
  const indexes = config.indexes.map((index): Constraint => ({
    kind: index.config.unique ? 'UNIQUE INDEX' : 'INDEX',
    name: index.config.name ?? '',
    condition: indexCondition(index),
  }));
  return [...columnUniques, ...tableUniques, ...checks, ...indexes];
}

function describedColumns(
  description: TableDescription,
  errors: string[],
): ReadonlyMap<string, string> {
  const name = qualifiedNameOf(getTableConfig(description.table));
  const columns = getTableColumns(description.table);
  const described = new Map<string, string>();
  for (const [key, column] of Object.entries(columns)) {
    const text = description.columns[key];
    if (text === undefined || text.trim() === '') {
      errors.push(`${name}: нет описания столбца ${column.name}`);
    } else {
      described.set(column.name, text);
    }
  }
  for (const key of Object.keys(description.columns)) {
    if (!(key in columns)) {
      errors.push(`${name}: описан столбец ${key}, которого нет в таблице`);
    }
  }
  return described;
}

function checkConstraintDescriptions(
  table: DocumentedTable,
  errors: string[],
): void {
  const names = new Set(table.constraints.map((constraint) => constraint.name));
  for (const constraint of table.constraints) {
    const text = table.description.constraints[constraint.name];
    if (constraint.name === '') {
      errors.push(`${table.qualifiedName}: у ${constraint.kind} нет имени`);
    } else if (text === undefined || text.trim() === '') {
      errors.push(
        `${table.qualifiedName}: нет описания ${constraint.kind} ${constraint.name}`,
      );
    }
  }
  for (const name of Object.keys(table.description.constraints)) {
    if (!names.has(name)) {
      errors.push(
        `${table.qualifiedName}: описано ограничение ${name}, которого нет в таблице`,
      );
    }
  }
}

function documentedTables(): readonly DocumentedTable[] {
  const errors: string[] = [];
  const schemaTables = Object.values(schema).filter((value) =>
    is(value, PgTable),
  );
  const described = new Set<PgTable>();
  const typesByExport = tableTypesByExport();
  const tables = tableDescriptions.map((description): DocumentedTable => {
    const config = getTableConfig(description.table);
    if (description.description.trim() === '') {
      errors.push(`${qualifiedNameOf(config)}: нет описания таблицы`);
    }
    if (described.has(description.table)) {
      errors.push(`${qualifiedNameOf(config)}: таблица описана дважды`);
    }
    described.add(description.table);
    const table: DocumentedTable = {
      schemaName: schemaOf(config),
      qualifiedName: qualifiedNameOf(config),
      entityName: entityNameOf(config),
      config,
      description,
      columnDescriptions: describedColumns(description, errors),
      constraints: constraintsOf(config),
      types: tableTypesOf(
        description.table,
        qualifiedNameOf(config),
        typesByExport,
        errors,
      ),
    };
    checkConstraintDescriptions(table, errors);
    return table;
  });
  for (const table of schemaTables) {
    if (!described.has(table)) {
      errors.push(
        `${qualifiedNameOf(getTableConfig(table))}: нет describeTable в src/schema/descriptions.ts`,
      );
    }
  }
  if (errors.length > 0) {
    throw new Error(
      `Описания схемы базы не совпадают с таблицами:\n${errors.map((error) => `- ${error}`).join('\n')}`,
    );
  }
  return tables;
}

function tableByConfig(
  tables: readonly DocumentedTable[],
  table: PgTable,
): DocumentedTable {
  const found = tables.find(
    (documented) => documented.description.table === table,
  );
  if (found === undefined) {
    throw new Error(
      `Внешний ключ ведёт в таблицу ${getTableConfig(table).name}, которой нет в описаниях`,
    );
  }
  return found;
}

function primaryKeyColumns(config: TableConfig): ReadonlySet<string> {
  return new Set([
    ...config.columns
      .filter((column) => column.primary)
      .map((column) => column.name),
    ...config.primaryKeys.flatMap((key) =>
      key.columns.map((column) => column.name),
    ),
  ]);
}

function uniqueColumnSets(config: TableConfig): readonly string[] {
  const primary = config.primaryKeys.map((key) => columnList(key.columns));
  return [
    ...config.columns
      .filter((column) => column.primary || column.isUnique)
      .map((column) => column.name),
    ...primary,
    ...config.uniqueConstraints.map((unique) => columnList(unique.columns)),
  ];
}

function foreignKeysWith(
  config: TableConfig,
  column: PgColumn,
): readonly ForeignKey[] {
  return config.foreignKeys.filter((foreignKey) =>
    foreignKey
      .reference()
      .columns.some((referenced) => referenced.name === column.name),
  );
}

function escapeCell(text: string): string {
  return text.replaceAll('|', String.raw`\|`).replaceAll('\n', ' ');
}

function typeOf(column: PgColumn): string {
  const sqlType = column.getSQLType();
  const dimensions = '[]'.repeat(column.dimensions);
  return `${SHORT_TYPES[sqlType] ?? sqlType}${dimensions}`;
}

function erType(column: PgColumn): string {
  const type = typeOf(column);
  if (!/^[A-Za-z_][\w()[\]-]*$/u.test(type)) {
    throw new Error(
      `Тип ${type} столбца ${column.name} нельзя показать в erDiagram: добавь короткое имя в SHORT_TYPES`,
    );
  }
  return type;
}

function erKeys(table: DocumentedTable, column: PgColumn): string {
  const keys = [
    primaryKeyColumns(table.config).has(column.name) ? 'PK' : undefined,
    foreignKeysWith(table.config, column).length > 0 ? 'FK' : undefined,
    column.isUnique ||
    table.config.uniqueConstraints.some(
      (unique) =>
        unique.columns.length === 1 && unique.columns[0]?.name === column.name,
    )
      ? 'UK'
      : undefined,
  ].filter((key) => key !== undefined);
  return keys.length === 0 ? '' : ` ${keys.join(', ')}`;
}

function erRelationships(
  tables: readonly DocumentedTable[],
): readonly string[] {
  return tables.flatMap((table) =>
    table.config.foreignKeys.map((foreignKey) => {
      const reference = foreignKey.reference();
      const target = tableByConfig(tables, reference.foreignTable);
      const optional = reference.columns.some((column) => !column.notNull);
      const unique = uniqueColumnSets(table.config).includes(
        columnList(reference.columns),
      );
      return `  ${target.entityName} ${optional ? '|o' : '||'}--${unique ? 'o|' : 'o{'} ${table.entityName} : "${columnList(reference.columns)}"`;
    }),
  );
}

function erDiagram(tables: readonly DocumentedTable[]): string {
  const entities = tables.flatMap((table) => [
    `  ${table.entityName} {`,
    ...table.config.columns.map(
      (column) =>
        `    ${erType(column)} ${column.name}${erKeys(table, column)}`,
    ),
    '  }',
  ]);
  return [
    '```mermaid',
    'erDiagram',
    ...erRelationships(tables),
    ...entities,
    '```',
  ].join('\n');
}

function defaultOf(column: PgColumn): string {
  if (column.generatedIdentity !== undefined) {
    return `GENERATED ${column.generatedIdentity.type.toUpperCase()} AS IDENTITY`;
  }
  const value: unknown = column.default;
  if (value === undefined) return '';
  if (is(value, SQL)) return `\`${sqlText(value)}\``;
  if (typeof value === 'string') return `\`'${value}'\``;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return `\`${String(value)}\``;
  }
  throw new Error(`Значение по умолчанию столбца ${column.name} не показать`);
}

function foreignKeyNote(
  tables: readonly DocumentedTable[],
  foreignKey: ForeignKey,
): string {
  const reference = foreignKey.reference();
  const target = tableByConfig(tables, reference.foreignTable);
  const targetColumns =
    reference.foreignColumns.length === 1
      ? `${target.qualifiedName}.${columnList(reference.foreignColumns)}`
      : `${target.qualifiedName} (${columnList(reference.foreignColumns)})`;
  const via =
    reference.columns.length === 1
      ? ''
      : ` по (${reference.columns.map((column) => `\`${column.name}\``).join(', ')})`;
  const onDelete = (foreignKey.onDelete ?? 'no action').toUpperCase();
  return `→ \`${targetColumns}\`${via}, \`ON DELETE ${onDelete}\`.`;
}

function columnRows(
  tables: readonly DocumentedTable[],
  table: DocumentedTable,
): readonly string[] {
  const primary = primaryKeyColumns(table.config);
  return table.config.columns.map((column) => {
    const foreignKeys = foreignKeysWith(table.config, column);
    const marks = [
      primary.has(column.name) ? 'PK' : undefined,
      foreignKeys.length > 0 ? 'FK' : undefined,
    ].filter((mark) => mark !== undefined);
    const name = `\`${column.name}\`${marks.length === 0 ? '' : ` **${marks.join(', ')}**`}`;
    const description = [
      table.columnDescriptions.get(column.name) ?? '',
      ...foreignKeys.map((foreignKey) => foreignKeyNote(tables, foreignKey)),
    ].join(' ');
    return `| ${name} | \`${typeOf(column)}\` | ${column.notNull ? 'NOT NULL' : 'NULL'} | ${defaultOf(column)} | ${escapeCell(description)} |`;
  });
}

function constraintRows(table: DocumentedTable): readonly string[] {
  return table.constraints.map(
    (constraint) =>
      `| ${constraint.kind} \`${constraint.name}\` | \`${escapeCell(constraint.condition)}\` | ${escapeCell(table.description.constraints[constraint.name] ?? '')} |`,
  );
}

function tableSection(
  tables: readonly DocumentedTable[],
  table: DocumentedTable,
): string {
  const constraints = constraintRows(table);
  return [
    `### ${table.qualifiedName}`,
    '',
    table.description.description,
    '',
    `Тип строки — \`${table.types.select}\`, новой строки для вставки — \`${table.types.insert}\` (\`@job-market/database\`).`,
    '',
    '| Столбец | Тип | NULL | По умолчанию | Описание |',
    '| --- | --- | --- | --- | --- |',
    ...columnRows(tables, table),
    ...(constraints.length === 0
      ? []
      : [
          '',
          '| Ограничение | Условие | Смысл |',
          '| --- | --- | --- |',
          ...constraints,
        ]),
  ].join('\n');
}

function schemaNames(tables: readonly DocumentedTable[]): readonly string[] {
  const others = [...new Set(tables.map((table) => table.schemaName))]
    .filter((name) => name !== PUBLIC_SCHEMA)
    .toSorted();
  return [PUBLIC_SCHEMA, ...others];
}

export function documentedTableNames(): readonly string[] {
  return documentedTables().map((table) => table.qualifiedName);
}

export function renderDatabaseDoc(): string {
  const tables = documentedTables();
  const sections = schemaNames(tables).flatMap((schemaName) =>
    [`## Схема \`${schemaName}\``].concat(
      tables
        .filter((table) => table.schemaName === schemaName)
        .map((table) => tableSection(tables, table)),
    ),
  );
  return `${[
    '# База данных',
    '',
    '> Страница сгенерирована `pnpm docs:generate` из схемы drizzle в `packages/database/src/schema`: руками не правится. Описания таблиц, столбцов, ограничений и индексов лежат рядом с таблицами, в файлах `*.description.ts` (`describeTable`). `pnpm check` падает, если страница разошлась с кодом.',
    '',
    'Таблицы без схемы Postgres лежат в `public`. Стрелка на схеме подписана столбцом внешнего ключа.',
    '',
    '## ER-схема',
    '',
    erDiagram(tables),
    '',
    ...sections.flatMap((section) => [section, '']),
  ]
    .join('\n')
    .trimEnd()}\n`;
}
