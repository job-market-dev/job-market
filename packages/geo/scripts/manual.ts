import { normalizeName } from '../src/normalize.ts';
import { inserts, joinStatements } from './sql.ts';

export type RegionInput = {
  readonly code: string;
  readonly nameRu: string;
  readonly nameEn: string;
  readonly description: string;
  readonly countries: readonly string[];
  readonly aliases: readonly string[];
};

export type ManualAliasInput = {
  readonly alias: string;
  readonly lang: string;
} & ({ readonly countryCode: string } | { readonly cityId: number });

export type ManualInput = {
  readonly regions: readonly RegionInput[];
  readonly aliases: readonly ManualAliasInput[];
  readonly countryCodes: readonly string[];
};

export type ManualSql = {
  readonly sql: string;
  readonly regions: number;
  readonly aliases: number;
};

type AliasRow = readonly [
  string,
  string,
  string | null,
  string | null,
  string | null,
  number | null,
];

const REGIONS_NEXT = 'geo_regions_next';

export function buildManualSql(input: ManualInput): ManualSql {
  assertValid(input);

  const aliases = [
    ...input.regions.flatMap((region) => regionAliases(region)),
    ...input.aliases.map((alias) => manualAlias(alias)),
  ];
  const statements = [
    ...regionsSql(input.regions),
    ...aliasesSql(aliases),
    `DROP TABLE ${REGIONS_NEXT}`,
  ];
  return {
    sql: joinStatements(statements),
    regions: input.regions.length,
    aliases: aliases.length,
  };
}

function regionsSql(regions: readonly RegionInput[]): string[] {
  return [
    `CREATE TEMP TABLE ${REGIONS_NEXT} (LIKE geo_regions)`,
    ...inserts(
      REGIONS_NEXT,
      ['code', 'name_en', 'name_ru', 'description'],
      regions.map((region) => [
        region.code,
        region.nameEn,
        region.nameRu,
        region.description,
      ]),
    ),
    `MERGE INTO geo_regions AS target
USING ${REGIONS_NEXT} AS source ON target.code = source.code
WHEN MATCHED THEN UPDATE SET
  name_en = source.name_en, name_ru = source.name_ru, description = source.description,
  archived_at = NULL
WHEN NOT MATCHED THEN INSERT (code, name_en, name_ru, description)
  VALUES (source.code, source.name_en, source.name_ru, source.description)
WHEN NOT MATCHED BY SOURCE AND target.archived_at IS NULL THEN UPDATE SET archived_at = now()`,
    'DELETE FROM geo_region_countries',
    ...inserts(
      'geo_region_countries',
      ['region_code', 'country_code'],
      regions.flatMap((region) =>
        region.countries.map((country) => [region.code, country]),
      ),
    ),
  ];
}

function aliasesSql(aliases: readonly AliasRow[]): string[] {
  return [
    `DELETE FROM geo_aliases WHERE source = 'manual'`,
    ...inserts(
      'geo_aliases',
      [
        'normalized',
        'alias',
        'lang',
        'source',
        'country_code',
        'region_code',
        'city_id',
      ],
      aliases.map(
        ([normalized, alias, lang, countryCode, regionCode, cityId]) => [
          normalized,
          alias,
          lang,
          'manual',
          countryCode,
          regionCode,
          cityId,
        ],
      ),
    ),
  ];
}

function assertValid(input: ManualInput): void {
  const seen = new Set<string>();
  for (const region of input.regions) {
    const entry = `region ${region.code}`;
    if (seen.has(region.code)) throw manualDataError(entry, 'duplicate code');
    seen.add(region.code);
    if (region.countries.length === 0) {
      throw manualDataError(entry, 'no countries');
    }
    const unknown = region.countries.filter(
      (code) => !input.countryCodes.includes(code),
    );
    if (unknown.length > 0) {
      throw manualDataError(
        entry,
        `countries ${unknown.join(', ')} are not in src/generated/countries.ts`,
      );
    }
  }
  for (const alias of input.aliases) {
    const entry = `alias ${alias.alias}`;
    if (normalizeName(alias.alias) === '') {
      throw manualDataError(entry, 'empty after normalization');
    }
    if (
      'countryCode' in alias &&
      !input.countryCodes.includes(alias.countryCode)
    ) {
      throw manualDataError(
        entry,
        `country ${alias.countryCode} is not in src/generated/countries.ts`,
      );
    }
  }
}

function manualDataError(entry: string, problem: string): Error {
  return new Error(`${entry}: ${problem}`);
}

function regionAliases(region: RegionInput): AliasRow[] {
  const candidates: (readonly [string, string | null])[] = [
    [region.code, null],
    [region.nameEn, 'en'],
    [region.nameRu, 'ru'],
    ...region.aliases.map((alias) => [alias, null] as const),
  ];
  const seen = new Set<string>();
  const rows: AliasRow[] = [];
  for (const [alias, lang] of candidates) {
    const normalized = normalizeName(alias);
    if (normalized === '' || seen.has(normalized)) continue;
    seen.add(normalized);
    rows.push([normalized, alias, lang, null, region.code, null]);
  }
  return rows;
}

function manualAlias(alias: ManualAliasInput): AliasRow {
  const normalized = normalizeName(alias.alias);
  return 'countryCode' in alias
    ? [normalized, alias.alias, alias.lang, alias.countryCode, null, null]
    : [normalized, alias.alias, alias.lang, null, null, alias.cityId];
}
