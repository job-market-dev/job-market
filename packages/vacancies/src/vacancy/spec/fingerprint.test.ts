import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { vacancyFingerprint } from '../internal/fingerprint.ts';

describe('vacancyFingerprint', () => {
  test('ignores case, punctuation and spacing of the company and the title', () => {
    assert.equal(
      vacancyFingerprint({
        company: 'Airbnb',
        title: 'Senior Engineer, Payments',
      }),
      vacancyFingerprint({
        company: ' AIRBNB ',
        title: 'senior engineer — payments',
      }),
    );
  });

  test('differs for another company or another title', () => {
    const fingerprint = vacancyFingerprint({
      company: 'Airbnb',
      title: 'Engineer',
    });
    assert.notEqual(
      fingerprint,
      vacancyFingerprint({ company: 'Stripe', title: 'Engineer' }),
    );
    assert.notEqual(
      fingerprint,
      vacancyFingerprint({ company: 'Airbnb', title: 'Designer' }),
    );
  });
});
