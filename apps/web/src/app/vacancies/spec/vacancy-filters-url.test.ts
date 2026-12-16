import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pageHref } from '../../page-href.ts';
import {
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
