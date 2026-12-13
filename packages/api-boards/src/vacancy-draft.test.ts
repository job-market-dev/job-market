import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { claimedRawJob, modelAnswer, noPlaces } from './raw-job.test-utils.ts';
import { vacancyDraftOf } from './vacancy-draft.ts';

describe('vacancyDraftOf', () => {
  test('takes the source, the title and the company from the raw job, not from the model', () => {
    const rawJob = claimedRawJob();

    const draft = vacancyDraftOf(rawJob, modelAnswer(), noPlaces);

    assert.equal(draft.source, 'api');
    assert.equal(draft.sourceUrl, rawJob.url);
    assert.equal(draft.sourceName, 'Airbnb');
    assert.equal(draft.postedAt, rawJob.publishedAt);
    assert.equal(draft.expiresAt, rawJob.expiresAt);
    assert.equal(draft.companyId, rawJob.companyId);
    assert.equal(draft.places, noPlaces);
    assert.equal(draft.sourceDescription, rawJob.content);
    assert.equal(draft.fields.title, rawJob.title);
    assert.equal(draft.fields.company, 'Airbnb');
    assert.equal(draft.fields.language, 'en');
  });

  test('a workplace from the provider wins over the model', () => {
    assert.equal(
      vacancyDraftOf(
        claimedRawJob({ workplace: 'onsite' }),
        modelAnswer(),
        noPlaces,
      ).fields.workplace,
      'onsite',
    );
    assert.equal(
      vacancyDraftOf(claimedRawJob(), modelAnswer(), noPlaces).fields.workplace,
      'remote',
    );
  });

  test('a salary from the provider goes as is with the source provider', () => {
    const draft = vacancyDraftOf(
      claimedRawJob({
        salaryMin: 150_000,
        salaryMax: null,
        salaryCurrency: 'USD',
        salaryPeriod: 'year',
      }),
      modelAnswer(),
      noPlaces,
    );

    assert.equal(draft.salarySource, 'provider');
    assert.deepEqual(draft.fields.salary, {
      min: 150_000,
      max: null,
      currency: 'USD',
      period: 'year',
      raw: null,
      gross: null,
    });
  });

  test('a salary of the model is normalized and has the source text', () => {
    const draft = vacancyDraftOf(claimedRawJob(), modelAnswer(), noPlaces);

    assert.equal(draft.salarySource, 'text');
    assert.equal(draft.fields.salary?.currency, 'USD');
  });

  test('no salary or a nonsense salary of the model leaves the salary and its source empty', () => {
    for (const salary of [
      null,
      {
        min: 220_000,
        max: 180_000,
        currency: 'USD',
        period: 'year' as const,
        raw: null,
        gross: null,
      },
    ]) {
      const draft = vacancyDraftOf(
        claimedRawJob(),
        modelAnswer({ salary }),
        noPlaces,
      );
      assert.equal(draft.fields.salary, null);
      assert.equal(draft.salarySource, null);
    }
  });
});
