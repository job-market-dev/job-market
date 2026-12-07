import type { CountryCode } from '../src/generated/countries.ts';

export type ManualAlias = {
  readonly alias: string;
  readonly lang: string;
} & ({ readonly countryCode: CountryCode } | { readonly cityId: number });

export const MANUAL_ALIASES: readonly ManualAlias[] = [
  { alias: 'England', lang: 'en', countryCode: 'GB' },
  { alias: 'Scotland', lang: 'en', countryCode: 'GB' },
  { alias: 'Wales', lang: 'en', countryCode: 'GB' },
  { alias: 'Англия', lang: 'ru', countryCode: 'GB' },
  { alias: 'Шотландия', lang: 'ru', countryCode: 'GB' },
  { alias: 'Уэльс', lang: 'ru', countryCode: 'GB' },
  { alias: 'РФ', lang: 'abbr', countryCode: 'RU' },
  { alias: 'KSA', lang: 'abbr', countryCode: 'SA' },
  { alias: 'Штаты', lang: 'ru', countryCode: 'US' },
  { alias: 'SPb', lang: 'abbr', cityId: 498_817 },
  { alias: 'Мск', lang: 'abbr', cityId: 524_901 },
  { alias: 'Екб', lang: 'abbr', cityId: 1_486_209 },
  { alias: 'Нск', lang: 'abbr', cityId: 1_496_747 },
];
