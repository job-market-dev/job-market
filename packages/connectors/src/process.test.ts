import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Classifier } from '@job-market/classifier';
import type { Classification } from '@job-market/classifier';
import { Extractor } from '@job-market/extractor';
import type { ExtractedRole } from '@job-market/extractor';
import type { PublicationForModel } from '@job-market/publication-text';
import { Effect } from 'effect';

import type { ProcessOutcome } from './contract.ts';
import { extractedRole } from './fixtures.test-utils.ts';
import { classifyAndExtract, extractOnly, NO_ROLES_NOTE } from './process.ts';

const publication = (content: string): PublicationForModel => ({
  connector: 'open-telegram',
  content,
  postedAt: new Date('2026-11-20T10:00:00.000Z'),
  author: null,
});

function models(
  classification: Classification,
  roles: readonly ExtractedRole[],
) {
  const calls = { classify: 0, extract: 0 };
  return {
    calls,
    run: (
      outcome: Effect.Effect<ProcessOutcome, unknown, Classifier | Extractor>,
    ): ProcessOutcome =>
      Effect.runSync(
        outcome.pipe(
          Effect.provideService(
            Classifier,
            Classifier.of({
              classify: () =>
                Effect.sync(() => {
                  calls.classify += 1;
                  return classification;
                }),
            }),
          ),
          Effect.provideService(
            Extractor,
            Extractor.of({
              extract: () =>
                Effect.sync(() => {
                  calls.extract += 1;
                  return [...roles];
                }),
            }),
          ),
          Effect.orDie,
        ),
      ),
  };
}

describe('a publication without letters', () => {
  const texts = ['', '  \n', '🔥🔥🔥', '+', '👇 2026'];

  test('is empty and neither the classifier nor the extractor is called', () => {
    for (const content of texts) {
      const fake = models({ kind: 'vacancy' }, [extractedRole()]);

      const classified = fake.run(classifyAndExtract(publication(content)));
      const extracted = fake.run(extractOnly(publication(content)));

      assert.deepEqual(classified, { kind: 'not_vacancy', reason: 'empty' });
      assert.deepEqual(extracted, { kind: 'not_vacancy', reason: 'empty' });
      assert.deepEqual(fake.calls, { classify: 0, extract: 0 });
    }
  });

  test('is not empty when it is a bare link', () => {
    const role = extractedRole();
    const fake = models({ kind: 'vacancy' }, [role]);

    const outcome = fake.run(
      classifyAndExtract(publication('https://lnkd.in/abc')),
    );

    assert.deepEqual(outcome, { kind: 'vacancy', roles: [role] });
    assert.deepEqual(fake.calls, { classify: 1, extract: 1 });
  });
});

describe('classifyAndExtract', () => {
  test('a post the classifier rejects keeps its verdict and the extractor is not called', () => {
    const fake = models(
      { kind: 'not_vacancy', reason: 'trash', note: 'Ищет работу' },
      [],
    );

    const outcome = fake.run(classifyAndExtract(publication('Ищу работу')));

    assert.deepEqual(outcome, {
      kind: 'not_vacancy',
      reason: 'trash',
      note: 'Ищет работу',
    });
    assert.equal(fake.calls.extract, 0);
  });

  test('a vacancy gives the roles of the extractor', () => {
    const role = extractedRole();
    const fake = models({ kind: 'vacancy' }, [role]);

    const outcome = fake.run(classifyAndExtract(publication('Ищем PM')));

    assert.deepEqual(outcome, { kind: 'vacancy', roles: [role] });
  });

  test('a vacancy without roles is trash with the note of the extractor', () => {
    const fake = models({ kind: 'vacancy' }, []);

    const outcome = fake.run(classifyAndExtract(publication('Ищем PM')));

    assert.deepEqual(outcome, {
      kind: 'not_vacancy',
      reason: 'trash',
      note: NO_ROLES_NOTE,
    });
  });
});

describe('extractOnly', () => {
  test('roles of the extractor are a vacancy without the classifier', () => {
    const role = extractedRole();
    const fake = models({ kind: 'vacancy' }, [role]);

    const outcome = fake.run(extractOnly(publication('Ищем PM')));

    assert.deepEqual(outcome, { kind: 'vacancy', roles: [role] });
    assert.equal(fake.calls.classify, 0);
  });
});
