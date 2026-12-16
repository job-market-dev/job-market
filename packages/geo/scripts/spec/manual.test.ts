import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildManualSql } from '../manual.ts';
import type { ManualAliasInput, ManualInput, RegionInput } from '../manual.ts';

function region(overrides: Partial<RegionInput> = {}): RegionInput {
  return {
    code: 'cis',
    nameRu: 'СНГ',
    nameEn: 'CIS',
    description: 'Бывшие республики СССР.',
    countries: ['KZ', 'RU'],
    aliases: [],
    ...overrides,
  };
}

function input(
  regions: readonly RegionInput[],
  aliases: readonly ManualAliasInput[] = [],
): ManualInput {
  return {
    regions,
    aliases,
    countryCodes: ['AT', 'CH', 'DE', 'GB', 'KZ', 'RU'],
  };
}

describe('buildManualSql', () => {
  test('an unknown country code in a region is an error', () => {
    assert.throws(
      () => buildManualSql(input([region({ countries: ['KZZ', 'RU'] })])),
      /^Error: region cis: countries KZZ are not in/u,
    );
  });

  test('a region without countries is an error', () => {
    assert.throws(() => buildManualSql(input([region({ countries: [] })])), {
      message: 'region cis: no countries',
    });
  });

  test('a repeated region code is an error', () => {
    assert.throws(
      () =>
        buildManualSql(input([region({ code: 'eu' }), region({ code: 'eu' })])),
      { message: 'region eu: duplicate code' },
    );
  });

  test('an unknown country code in a manual alias is an error', () => {
    assert.throws(
      () =>
        buildManualSql(
          input(
            [region()],
            [{ alias: 'Англия', lang: 'ru', countryCode: 'EN' }],
          ),
        ),
      /^Error: alias Англия: country EN is not in/u,
    );
  });

  test('region names that normalize the same become one alias', () => {
    const dach = region({
      code: 'dach',
      nameRu: 'DACH',
      nameEn: 'DACH',
      countries: ['AT', 'CH', 'DE'],
      aliases: ['D-A-CH'],
    });
    const result = buildManualSql(
      input([dach], [{ alias: 'SPb', lang: 'abbr', cityId: 498_817 }]),
    );
    assert.equal(result.aliases, 3);
    assert.ok(
      result.sql.includes(
        "('dach', 'dach', NULL, 'manual', NULL, 'dach', NULL)",
      ),
    );
    assert.ok(
      result.sql.includes(
        "('d a ch', 'D-A-CH', NULL, 'manual', NULL, 'dach', NULL)",
      ),
    );
    assert.ok(
      result.sql.includes(
        "('spb', 'SPb', 'abbr', 'manual', NULL, NULL, 498817)",
      ),
    );
  });
});
