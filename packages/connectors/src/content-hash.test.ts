import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { contentHash } from './content-hash.ts';

const VACANCY = [
  '**People Associate – Working Student**',
  '**Wolt** is a company known for its online food and goods delivery service.',
  '[Job description on LinkedIn.](https://de.linkedin.com/jobs/view/4491870331)',
].join('\n');

describe('contentHash', () => {
  test('gives the same hash as the publications already written', () => {
    assert.equal(
      contentHash(VACANCY),
      '6e07417a1f487177ddd23fe77c4c1661272479412513508f4c534fd674ed612d',
    );
    assert.equal(
      contentHash(
        'Ищем Senior Go-разработчика 🚀\r\n\tУдалёнка,  ЗП от 300к\n__Ещё вакансии:__ https://t.me/forgo/',
      ),
      '6328e73b8ebd1ccec3c3de1097e4252b7e4fab94150354d7658ca6bd1a911b69',
    );
    assert.equal(
      contentHash(''),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  test('ignores the cross-promo footer of the channel', () => {
    assert.equal(
      contentHash(`${VACANCY}\n\n**Больше вакансий в HR:** https://t.me/forhr`),
      contentHash(
        `${VACANCY}\n\n**Больше вакансий для ТОПов:** https://t.me/forchiefs`,
      ),
    );
    assert.equal(
      contentHash(`${VACANCY}\nMore jobs: https://t.me/remotegeekjob`),
      contentHash(VACANCY),
    );
  });

  test('ignores whitespace differences', () => {
    assert.equal(
      contentHash(`  ${VACANCY.replaceAll('\n', '\n\n')}  `),
      contentHash(VACANCY),
    );
  });

  test('keeps contacts and the vacancy text', () => {
    assert.notEqual(
      contentHash(`${VACANCY}\nПисать: https://t.me/hr_anna`),
      contentHash(VACANCY),
    );
    assert.notEqual(
      contentHash(VACANCY.replace('Wolt', 'Bolt')),
      contentHash(VACANCY),
    );
  });
});
