import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { modelVacancy, TREE } from './fixtures.test-utils.ts';
import { toRole } from './normalize.ts';
import type { ModelPlace, ModelVacancy } from './vacancy.ts';

const role = (overrides: Partial<ModelVacancy>) =>
  toRole(TREE, modelVacancy(overrides));

const place = (fields: Partial<ModelPlace>): ModelPlace => ({
  role: 'office',
  city: null,
  country: null,
  region: null,
  raw: '',
  ...fields,
});

describe('toRole', () => {
  test('places: empty and repeated places are removed, an empty raw is built from fields', () => {
    const { places } = role({
      places: [
        place({ role: 'hiring', region: 'ЕС', raw: 'remote из ЕС' }),
        place({ city: 'Berlin', country: 'Germany' }),
        place({ city: 'berlin', country: 'germany', raw: 'Berlin' }),
        place({ city: ' ', country: '', raw: 'где-то' }),
      ],
    });

    assert.deepEqual(places, [
      place({ role: 'hiring', region: 'ЕС', raw: 'remote из ЕС' }),
      place({ city: 'Berlin', country: 'Germany', raw: 'Berlin, Germany' }),
    ]);
  });

  test('skills: repeats are removed and a required skill leaves the nice-to-have list', () => {
    const result = role({
      skills: ['react', 'React', 'TypeScript'],
      niceSkills: ['typescript', 'Next.js'],
    });

    assert.deepEqual(result.skills, ['react', 'TypeScript']);
    assert.deepEqual(result.niceSkills, ['Next.js']);
  });

  test('experience outside 0–30 years is dropped', () => {
    assert.equal(role({ experienceYearsMin: 45 }).experienceYearsMin, null);
    assert.equal(role({ experienceYearsMin: 0 }).experienceYearsMin, 0);
  });

  test('a repeated language keeps the higher level', () => {
    const { languages } = role({
      languages: [
        { code: 'en', level: 'B1' },
        { code: 'EN', level: 'C1' },
      ],
    });

    assert.deepEqual(languages, [{ code: 'en', level: 'C1' }]);
  });

  test('section items lose list markers, blank items are removed', () => {
    const { responsibilities } = role({
      responsibilities: ['• Писать тесты', '   ', '2) Ревьюить код'],
    });

    assert.deepEqual(responsibilities, ['Писать тесты', 'Ревьюить код']);
  });
});
