import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  providerVacancyToParse,
  modelAnswer,
} from '../../spec/provider-vacancy.test-utils.ts';
import { newVacancyOf } from '../internal/new-vacancy.ts';

describe('newVacancyOf', () => {
  test('takes the source, the title and the company from the provider vacancy, not from the model', () => {
    const providerVacancy = providerVacancyToParse();

    const newVacancy = newVacancyOf(providerVacancy, modelAnswer());

    assert.equal(newVacancy.source, 'api');
    assert.equal(newVacancy.sourceUrl, providerVacancy.url);
    assert.equal(newVacancy.sourceName, 'Airbnb');
    assert.equal(newVacancy.postedAt, providerVacancy.publishedAt);
    assert.equal(newVacancy.expiresAt, providerVacancy.expiresAt);
    assert.equal(newVacancy.companyId, providerVacancy.companyId);
    assert.equal(newVacancy.sourceDescription, providerVacancy.content);
    assert.equal(newVacancy.fields.title, providerVacancy.title);
    assert.equal(newVacancy.fields.company, 'Airbnb');
    assert.equal(newVacancy.fields.language, 'en');
  });

  test('a workplace from the provider wins over the model', () => {
    assert.equal(
      newVacancyOf(
        providerVacancyToParse({ workplace: 'onsite' }),
        modelAnswer(),
      ).fields.workplace,
      'onsite',
    );
    assert.equal(
      newVacancyOf(providerVacancyToParse(), modelAnswer()).fields.workplace,
      'remote',
    );
  });

  test('a salary from the provider goes as is with the source provider', () => {
    const newVacancy = newVacancyOf(
      providerVacancyToParse({
        salaryMin: 150_000,
        salaryMax: null,
        salaryCurrency: 'USD',
        salaryPeriod: 'year',
      }),
      modelAnswer(),
    );

    assert.equal(newVacancy.salarySource, 'provider');
    assert.deepEqual(newVacancy.fields.salary, {
      min: 150_000,
      max: null,
      currency: 'USD',
      period: 'year',
      raw: null,
      gross: null,
    });
  });

  test('a salary of the model is normalized and has the source text', () => {
    const newVacancy = newVacancyOf(providerVacancyToParse(), modelAnswer());

    assert.equal(newVacancy.salarySource, 'text');
    assert.equal(newVacancy.fields.salary?.currency, 'USD');
  });

  test('no salary or a nonsense salary of the model leaves the salary and its source empty', () => {
    for (const salary of [
      {
        min: null,
        max: null,
        currency: null,
        period: null,
        raw: null,
        gross: null,
      },
      {
        min: 220_000,
        max: 180_000,
        currency: 'USD',
        period: 'year' as const,
        raw: null,
        gross: null,
      },
    ]) {
      const newVacancy = newVacancyOf(
        providerVacancyToParse(),
        modelAnswer({ salary }),
      );
      assert.equal(newVacancy.fields.salary, null);
      assert.equal(newVacancy.salarySource, null);
    }
  });

  test('an empty country, city or region of a place becomes null', () => {
    const newVacancy = newVacancyOf(
      providerVacancyToParse(),
      modelAnswer({
        places: [
          {
            raw: 'Remote — EU',
            country: '',
            city: ' ',
            region: 'EU',
            remote: true,
          },
        ],
      }),
    );

    assert.deepEqual(newVacancy.fields.places, [
      {
        raw: 'Remote — EU',
        country: null,
        city: null,
        region: 'EU',
        remote: true,
      },
    ]);
  });
});
