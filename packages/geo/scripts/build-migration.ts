import { writeFile } from 'node:fs/promises';

import { COUNTRY_CODES } from '../src/generated/countries.ts';
import { REGIONS } from '../src/regions.ts';
import { formatWithOxfmt, generateMigration } from './commands.ts';
import { COUNTRIES_PATH, buildCountriesModule } from './countries-module.ts';
import { openGeonamesSources } from './download.ts';
import { readGeonames } from './geonames.ts';
import { MANUAL_ALIASES } from './manual-aliases.ts';
import { buildManualSql } from './manual.ts';
import { buildGeonamesSql } from './sql.ts';

const BUILD_PARTS = ['geonames', 'manual'] as const;
type BuildPart = (typeof BUILD_PARTS)[number];

type BuiltPart = {
  readonly sql: string;
  readonly files: readonly {
    readonly path: string;
    readonly content: string;
  }[];
  readonly report: readonly string[];
};

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error);
  process.exit(1);
}

async function main(args: readonly string[]): Promise<void> {
  const part = args.find((arg) => !arg.startsWith('--'));
  if (!isBuildPart(part)) {
    console.error(
      `Usage: pnpm geo:build <${BUILD_PARTS.join(' | ')}> [--refresh]`,
    );
    process.exitCode = 1;
    return;
  }

  const built =
    part === 'geonames'
      ? await buildGeonamesPart(args.includes('--refresh'))
      : buildManualPart();

  const migrationPath = await generateMigration(`geo_${part}`);
  await writeFileOrThrow(migrationPath, built.sql);
  for (const file of built.files) {
    // oxlint-disable-next-line no-await-in-loop -- файлы пишутся по одному: после ошибки остальные не пишутся
    await writeFileOrThrow(file.path, file.content);
  }

  const files = built.files.map((file) => file.path);
  if (files.length > 0) await formatWithOxfmt(files);

  const size = `${(Buffer.byteLength(built.sql) / 1024).toFixed(0)} КБ`;
  console.log(
    [
      ...built.report,
      `Записано: ${[`${migrationPath} (${size})`, ...files].join(', ')}`,
    ].join(' '),
  );
}

function isBuildPart(value: string | undefined): value is BuildPart {
  return BUILD_PARTS.some((known) => known === value);
}

async function buildGeonamesPart(refresh: boolean): Promise<BuiltPart> {
  const data = await readGeonames(
    await openGeonamesSources(refresh),
    COUNTRY_CODES,
  );
  return {
    sql: buildGeonamesSql(data),
    files: [
      {
        path: COUNTRIES_PATH,
        content: buildCountriesModule(
          data.countries.map((country) => country.code),
        ),
      },
    ],
    report: [
      `Стран: ${String(data.countries.length)}.`,
      `Городов: ${String(data.cities.length)} (отброшено ${String(data.droppedCities)}).`,
      `Названий: ${String(data.aliases.length)}.`,
    ],
  };
}

function buildManualPart(): BuiltPart {
  const manual = buildManualSql({
    regions: REGIONS,
    aliases: MANUAL_ALIASES,
    countryCodes: COUNTRY_CODES,
  });
  const sizes = REGIONS.map(
    (region) => `${region.code} ${String(region.countries.length)}`,
  );
  return {
    sql: manual.sql,
    files: [],
    report: [
      `Регионов: ${String(manual.regions)} (${sizes.join(', ')}).`,
      `Ручных названий: ${String(manual.aliases)}.`,
    ],
  };
}

async function writeFileOrThrow(path: string, content: string): Promise<void> {
  await writeFile(path, content).catch((cause: unknown) => {
    throw new Error(`Writing ${path} failed`, { cause });
  });
}
