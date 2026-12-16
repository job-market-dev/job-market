import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pageHref } from '../../page-href.ts';
import {
  VACANCY_FILTERS,
  countedOptionsOf,
  filterPillsOf,
  parseFilters,
  serializeFilters,
  withFilter,
} from '../vacancy-filters-url.ts';

const noFilters = parseFilters({});

function searchOf(href: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(href.replace(/^\?/u, '')));
}

describe('vacancy-filters-url', () => {
  test('С3. Фильтр даты', () => {
    const query = serializeFilters(withFilter(noFilters, 'posted', ['7d']));
    const filters = parseFilters(searchOf(query));

    assert.equal(query, 'posted=7d');
    assert.deepEqual(filters, { posted: ['7d'] });
    assert.deepEqual(
      filterPillsOf(filters).map(({ label }) => label),
      ['За неделю'],
    );
  });

  test('С5. Число у значения не зависит от своего фильтра', () => {
    const options = VACANCY_FILTERS[0]?.options ?? [];
    const counts = { '1d': 0, '3d': 0, '7d': 1, '30d': 2 };

    const unselected = countedOptionsOf(options, [], counts);
    const selectedZero = countedOptionsOf(options, ['1d'], counts);
    const withoutCounts = countedOptionsOf(options, []);

    assert.deepEqual(
      unselected.map(({ value, count, disabled }) => [value, count, disabled]),
      [
        ['1d', 0, true],
        ['3d', 0, true],
        ['7d', 1, false],
        ['30d', 2, false],
      ],
    );
    assert.deepEqual(
      selectedZero.map(({ disabled }) => disabled),
      [false, true, false, false],
    );
    assert.deepEqual(
      withoutCounts.map(({ count, disabled }) => [count, disabled]),
      [
        [undefined, false],
        [undefined, false],
        [undefined, false],
        [undefined, false],
      ],
    );
  });

  test('С11. Плашки и сброс', () => {
    const filters = parseFilters(searchOf('?posted=7d&page=3'));
    const [pill] = filterPillsOf(filters);

    assert.equal(pill?.query, '');
    assert.equal(serializeFilters(noFilters), '');
  });

  test('С12. Мусор в адресе', () => {
    const filters = parseFilters(
      searchOf('?posted=xyz&grade=boss&company=123&extra=foo'),
    );

    assert.deepEqual(filters, noFilters);
    assert.equal(serializeFilters(filters), '');
  });

  test('С13. Переключатель страниц хранит фильтры', () => {
    const filters = parseFilters({ posted: '7d' });
    const href = pageHref(serializeFilters(filters), 2);

    assert.equal(href, '?posted=7d&page=2');
    assert.deepEqual(parseFilters(searchOf(href)), filters);
  });
});
