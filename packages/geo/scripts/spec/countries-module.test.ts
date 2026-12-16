import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

import { COUNTRY_CODES } from '../../src/generated/countries.ts';
import { COUNTRIES_PATH, buildCountriesModule } from '../countries-module.ts';

describe('buildCountriesModule', () => {
  test('lists the codes of the migration, sorted', () => {
    const module = buildCountriesModule(['XK', 'AU', 'DE']);
    assert.ok(module.includes("  'AU',\n  'DE',\n  'XK',\n] as const;"));
  });

  test('builds the committed src/generated/countries.ts from its own codes', async () => {
    const committed = await readFile(COUNTRIES_PATH, 'utf8');
    assert.equal(buildCountriesModule(COUNTRY_CODES), committed);
  });
});
