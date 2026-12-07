import { normalizeName } from '../src/normalize.ts';

export type GeonamesSources = {
  readonly countryInfo: AsyncIterable<string>;
  readonly cities: AsyncIterable<string>;
  readonly alternateNames: AsyncIterable<string>;
};

export type CountryRecord = {
  readonly code: string;
  readonly iso3: string;
  readonly geonameId: number;
  readonly continent: string;
  readonly nameEn: string;
  readonly nameRu: string;
  readonly population: number;
};

export type CityRecord = {
  readonly id: number;
  readonly countryCode: string;
  readonly admin1Code: string | null;
  readonly name: string;
  readonly nameEn: string | null;
  readonly nameRu: string | null;
  readonly lat: number;
  readonly lng: number;
  readonly population: number;
  readonly timezone: string;
};

export type AliasRecord = {
  readonly normalized: string;
  readonly alias: string;
  readonly lang: string | null;
  readonly countryCode: string | null;
  readonly cityId: number | null;
};

export type GeonamesData = {
  readonly countries: readonly CountryRecord[];
  readonly cities: readonly CityRecord[];
  readonly aliases: readonly AliasRecord[];
  readonly droppedCities: number;
};

const REMOVED_COUNTRY_CODES = new Set(['CS', 'AN']);
const EXCLUDED_FEATURE_CODES = new Set([
  'PPLX',
  'PPLH',
  'PPLQ',
  'PPLW',
  'PPLCH',
]);
const ALIAS_LANGUAGES = ['ru', 'en', 'abbr'];

const COUNTRY_INFO_COLUMNS = 19;
const CITY_COLUMNS = 19;
const ALTERNATE_NAME_COLUMNS = 10;

type RowPosition = { readonly file: string; readonly line: number };

type CountryRow = {
  readonly country: CountryRecord;
  readonly name: string;
  readonly firstLanguage: string | null;
};

type CityRow = { readonly city: CityRecord; readonly asciiName: string };

type CityRows = { readonly kept: readonly CityRow[]; readonly dropped: number };

type AlternateName = {
  readonly name: string;
  readonly lang: string;
  readonly preferred: boolean;
  readonly short: boolean;
  readonly colloquial: boolean;
};

type LanguagesByPlaceId = Readonly<Record<number, readonly string[]>>;

type AlternateNamesByPlaceId = Readonly<
  Record<number, readonly AlternateName[]>
>;

export async function readGeonames(
  sources: GeonamesSources,
  previousCountryCodes: readonly string[],
): Promise<GeonamesData> {
  const countries = await readCountryInfo(sources.countryInfo);

  const codes = countries.map((row) => row.country.code);
  const removed = previousCountryCodes.filter((code) => !codes.includes(code));
  if (removed.length > 0) {
    throw new Error(
      `Countries ${removed.join(', ')} are missing from the new countryInfo`,
    );
  }

  const cities = await readCities(sources.cities, codes);
  const alternates = await readAlternateNames(
    sources.alternateNames,
    languagesByPlaceId(countries, cities.kept),
  );
  return assemble(countries, cities, alternates);
}

function assemble(
  countries: readonly CountryRow[],
  cities: CityRows,
  alternates: AlternateNamesByPlaceId,
): GeonamesData {
  const aliases: AliasRecord[] = [];
  for (const { country, name } of countries) {
    const own = [name, country.code, country.iso3];
    const place = { countryCode: country.code, cityId: null };
    aliases.push(
      ...placeAliases(own, alternates[country.geonameId] ?? [], place),
    );
  }
  const cityRecords: CityRecord[] = [];
  for (const { city, asciiName } of cities.kept) {
    const names = alternates[city.id] ?? [];
    const nameEn = pickDisplayName(names, 'en');
    cityRecords.push({
      ...city,
      nameEn: nameEn === city.name ? null : nameEn,
      nameRu: pickDisplayName(names, 'ru'),
    });
    const place = { countryCode: null, cityId: city.id };
    aliases.push(...placeAliases([city.name, asciiName], names, place));
  }
  return {
    countries: countries.map((row) => row.country),
    cities: cityRecords,
    aliases,
    droppedCities: cities.dropped,
  };
}

const displayNames = {
  ru: new Intl.DisplayNames(['ru'], { type: 'region', fallback: 'none' }),
  en: new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }),
};

function countryDisplayName(
  locale: keyof typeof displayNames,
  code: string,
): string {
  const name = displayNames[locale].of(code);
  if (name === undefined || name === code) {
    throw new Error(
      `Intl.DisplayNames has no ${locale} name for country ${code}`,
    );
  }
  return name;
}

async function readCountryInfo(
  lines: AsyncIterable<string>,
): Promise<CountryRow[]> {
  const file = 'countryInfo.txt';
  const rows: CountryRow[] = [];
  let line = 0;
  for await (const text of lines) {
    line += 1;
    if (text === '' || text.startsWith('#')) continue;
    const position = { file, line };
    const cells = splitRow(text, COUNTRY_INFO_COLUMNS, position);
    const code = cell(cells, 0);
    if (REMOVED_COUNTRY_CODES.has(code)) continue;

    const geonameId = parseInteger(cell(cells, 16), 'geonameid', position);
    const population = parseInteger(cell(cells, 7), 'population', position);
    const firstLanguage = cell(cells, 15).split(',')[0]?.split('-')[0] ?? '';
    rows.push({
      country: {
        code,
        iso3: cell(cells, 1),
        geonameId,
        continent: cell(cells, 8),
        nameEn: countryDisplayName('en', code),
        nameRu: countryDisplayName('ru', code),
        population,
      },
      name: cell(cells, 4),
      firstLanguage: firstLanguage === '' ? null : firstLanguage,
    });
  }
  return rows;
}

async function readCities(
  lines: AsyncIterable<string>,
  countryCodes: readonly string[],
): Promise<CityRows> {
  const file = 'cities15000.txt';
  const kept: CityRow[] = [];
  let dropped = 0;
  let line = 0;
  for await (const text of lines) {
    line += 1;
    if (text === '') continue;
    const position = { file, line };
    const cells = splitRow(text, CITY_COLUMNS, position);
    const city = parseCity(cells, position);
    if (
      EXCLUDED_FEATURE_CODES.has(cell(cells, 7)) ||
      !countryCodes.includes(city.countryCode)
    ) {
      dropped += 1;
      continue;
    }
    kept.push({ city, asciiName: cell(cells, 2) });
  }
  return { kept, dropped };
}

function parseCity(
  cells: readonly string[],
  position: RowPosition,
): CityRecord {
  const admin1Code = cell(cells, 10);
  return {
    id: parseInteger(cell(cells, 0), 'geonameid', position),
    countryCode: cell(cells, 8),
    admin1Code: admin1Code === '' ? null : admin1Code,
    name: cell(cells, 1),
    nameEn: null,
    nameRu: null,
    lat: parseCoordinate(cell(cells, 4), 'latitude', position),
    lng: parseCoordinate(cell(cells, 5), 'longitude', position),
    population: parseInteger(cell(cells, 14), 'population', position),
    timezone: cell(cells, 17),
  };
}

function languagesByPlaceId(
  countries: readonly CountryRow[],
  cities: readonly CityRow[],
): LanguagesByPlaceId {
  const byCountry: Record<string, readonly string[]> = {};
  const languages: Record<number, readonly string[]> = {};
  for (const { country, firstLanguage } of countries) {
    const list =
      firstLanguage === null
        ? ALIAS_LANGUAGES
        : [...ALIAS_LANGUAGES, firstLanguage];
    byCountry[country.code] = list;
    languages[country.geonameId] = list;
  }
  for (const { city } of cities) {
    languages[city.id] = byCountry[city.countryCode] ?? ALIAS_LANGUAGES;
  }
  return languages;
}

async function readAlternateNames(
  lines: AsyncIterable<string>,
  languages: LanguagesByPlaceId,
): Promise<AlternateNamesByPlaceId> {
  const file = 'alternateNamesV2.txt';
  const names: Record<number, AlternateName[]> = {};
  let line = 0;
  for await (const text of lines) {
    line += 1;
    if (text === '') continue;
    const position = { file, line };
    const cells = splitRow(text, ALTERNATE_NAME_COLUMNS, position);
    const placeId = parseInteger(cell(cells, 1), 'geonameid', position);
    const lang = cell(cells, 2);
    const historic = cell(cells, 7) === '1';
    if (historic || languages[placeId]?.includes(lang) !== true) continue;

    const list = (names[placeId] ??= []);
    list.push({
      name: cell(cells, 3),
      lang,
      preferred: cell(cells, 4) === '1',
      short: cell(cells, 5) === '1',
      colloquial: cell(cells, 6) === '1',
    });
  }
  return names;
}

function pickDisplayName(
  names: readonly AlternateName[],
  lang: string,
): string | null {
  const candidates = names.filter(
    (name) => name.lang === lang && !name.colloquial,
  );
  const best =
    candidates.find((name) => name.preferred) ??
    candidates.find((name) => !name.short) ??
    candidates[0];
  return best?.name ?? null;
}

function placeAliases(
  own: readonly string[],
  alternates: readonly AlternateName[],
  place: Pick<AliasRecord, 'countryCode' | 'cityId'>,
): AliasRecord[] {
  const seen = new Set<string>();
  const result: AliasRecord[] = [];
  const candidates = [
    ...own.map((alias) => ({ alias, lang: null })),
    ...alternates.map((alternate) => ({
      alias: alternate.name,
      lang: alternate.lang,
    })),
  ];
  for (const { alias, lang } of candidates) {
    const normalized = normalizeName(alias);
    if (normalized === '' || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push({ normalized, alias, lang, ...place });
  }
  return result;
}

function splitRow(
  text: string,
  columns: number,
  position: RowPosition,
): string[] {
  const cells = text.split('\t');
  if (cells.length !== columns) {
    throw parseError(
      position,
      `expected ${String(columns)} columns, got ${String(cells.length)}`,
    );
  }
  return cells;
}

function cell(cells: readonly string[], index: number): string {
  return cells[index] ?? '';
}

function parseInteger(
  value: string,
  column: string,
  position: RowPosition,
): number {
  if (!/^-?\d+$/u.test(value)) {
    throw parseError(position, `${column} is not an integer: ${value}`);
  }
  return Number(value);
}

function parseCoordinate(
  value: string,
  column: string,
  position: RowPosition,
): number {
  const number = Number(value);
  if (value === '' || !Number.isFinite(number)) {
    throw parseError(position, `${column} is not a number: ${value}`);
  }
  return number;
}

function parseError(position: RowPosition, problem: string): Error {
  return new Error(
    `GeoNames file ${position.file}, line ${String(position.line)}: ${problem}`,
  );
}
