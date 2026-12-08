import { fileURLToPath } from 'node:url';

export const COUNTRIES_PATH = fileURLToPath(
  new URL('../src/generated/countries.ts', import.meta.url),
);

export function buildCountriesModule(codes: readonly string[]): string {
  const list = [...codes]
    .toSorted()
    .map((code) => `  '${code}',`)
    .join('\n');
  return `export const COUNTRY_CODES = [
${list}
] as const;

export type CountryCode = (typeof COUNTRY_CODES)[number];

const codes: ReadonlySet<string> = new Set(COUNTRY_CODES);

export function isCountryCode(value: string): value is CountryCode {
  return codes.has(value);
}
`;
}
