import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { isSameRole, titleKey } from './vacancy-duplicates.ts';
import type { DuplicateFields } from './vacancy-duplicates.ts';

function fields(overrides: Partial<DuplicateFields> = {}): DuplicateFields {
  return {
    title: 'Frontend Developer',
    seniority: null,
    workplace: null,
    countries: [],
    cities: [],
    ...overrides,
  };
}

describe('titleKey', () => {
  test('case, ё, emoji, punctuation and spaces do not distinguish titles', () => {
    assert.equal(
      titleKey('🔥 Senior  Frontend-разработчик (React)!'),
      titleKey('senior frontend разработчик react'),
    );
    assert.equal(titleKey('Бухгалтер-учётчик'), titleKey('бухгалтер учетчик'));
  });

  test('plus and hash stay: C++ and C# are different titles', () => {
    assert.notEqual(titleKey('C++ Developer'), titleKey('C# Developer'));
    assert.notEqual(titleKey('C++ Developer'), titleKey('C Developer'));
  });
});

describe('isSameRole', () => {
  test('the same title without contradictions is the same role', () => {
    assert.equal(
      isSameRole(
        fields({ seniority: 'senior', countries: ['DE', 'FR'] }),
        fields({
          title: 'frontend developer',
          workplace: 'remote',
          countries: ['DE'],
        }),
      ),
      true,
    );
  });

  test('a different title, level, workplace, country or city is another role', () => {
    const base = fields({
      seniority: 'senior',
      workplace: 'remote',
      countries: ['DE'],
      cities: [1],
    });
    assert.equal(
      isSameRole(base, { ...base, title: 'Frontend Developer (Vue)' }),
      false,
    );
    assert.equal(isSameRole(base, { ...base, seniority: 'junior' }), false);
    assert.equal(isSameRole(base, { ...base, workplace: 'onsite' }), false);
    assert.equal(isSameRole(base, { ...base, countries: ['FR'] }), false);
    assert.equal(isSameRole(base, { ...base, cities: [2] }), false);
  });

  test('a title without letters and digits is never a duplicate', () => {
    assert.equal(
      isSameRole(fields({ title: '🔥🔥' }), fields({ title: '🔥🔥' })),
      false,
    );
  });
});
