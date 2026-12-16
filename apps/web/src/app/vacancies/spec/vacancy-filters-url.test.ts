import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { pageHref } from '../../page-href.ts';
import {
  VACANCY_FILTERS,
  countedOptionsOf,
  filterPillsOf,
  parseFilters,
  serializeFilters,
  vacancyFiltersOf,
  withFilter,
} from '../vacancy-filters-url.ts';

const noFilters = parseFilters({});

const companyId = '00000000-0000-4000-8000-0000000000c0';

const companies = [{ id: companyId, name: 'Quokkasoft' }];

function optionsOf(param: string): (typeof VACANCY_FILTERS)[number]['options'] {
  return VACANCY_FILTERS.find((entry) => entry.param === param)?.options ?? [];
}

function searchOf(href: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(href.replace(/^\?/u, '')));
}

describe('vacancy-filters-url', () => {
  test('С3. Фильтр даты', () => {
    const query = serializeFilters(withFilter(noFilters, 'posted', ['7d']));
    const filters = parseFilters(searchOf(query));

    assert.equal(query, 'posted=7d');
    assert.deepEqual(filters, { ...noFilters, posted: ['7d'] });
    assert.deepEqual(
      filterPillsOf(filters).map(({ label }) => label),
      ['За неделю'],
    );
  });

  test('С5. Число у значения не зависит от своего фильтра', () => {
    const options = optionsOf('posted');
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

  test('С5. Число у значения не зависит от своего фильтра: грейд и формат', () => {
    const filters = parseFilters({ grade: 'junior' });
    const grades = countedOptionsOf(optionsOf('grade'), filters.grade, {
      junior: 1,
      middle: 1,
      senior: 1,
    });
    const workplaces = countedOptionsOf(
      optionsOf('workplace'),
      filters.workplace,
      { remote: 1, hybrid: 0, onsite: 0 },
    );

    assert.deepEqual(
      grades.find(({ value }) => value === 'middle'),
      { value: 'middle', label: 'Middle', count: 1, disabled: false },
    );
    assert.deepEqual(
      workplaces.map(({ label, count, disabled }) => [label, count, disabled]),
      [
        ['Удалённо', 1, false],
        ['Гибрид', 0, true],
        ['В офисе', 0, true],
      ],
    );
  });

  test('С11. Плашки и сброс', () => {
    const filters = parseFilters(
      searchOf(`?posted=7d&grade=senior&company=${companyId}&page=3`),
    );
    const pills = filterPillsOf(filters, companies);
    const gradePill = pills.find(({ label }) => label === 'Senior');
    const afterGrade = parseFilters(searchOf(gradePill?.query ?? ''));

    assert.deepEqual(
      pills.map(({ label }) => label),
      ['Senior', 'Quokkasoft', 'За неделю'],
    );
    assert.equal(gradePill?.query, `company=${companyId}&posted=7d`);
    assert.deepEqual(afterGrade, {
      ...noFilters,
      company: [companyId],
      posted: ['7d'],
    });
    assert.equal(serializeFilters(noFilters), '');
  });

  test('С4. Внутри фильтра «или», между фильтрами «и»', () => {
    const query = serializeFilters(
      withFilter(
        withFilter(noFilters, 'grade', ['middle', 'junior']),
        'workplace',
        ['remote'],
      ),
    );

    assert.equal(query, 'grade=junior,middle&workplace=remote');
    assert.deepEqual(parseFilters(searchOf(query)), {
      ...noFilters,
      grade: ['junior', 'middle'],
      workplace: ['remote'],
    });
  });

  test('С12. Мусор в адресе', () => {
    const filters = parseFilters(
      searchOf('?posted=xyz&grade=boss&company=123&extra=foo'),
    );

    assert.deepEqual(filters, noFilters);
    assert.equal(serializeFilters(filters), '');
  });

  test('С9. Дополнительно', () => {
    const relocation = serializeFilters(
      withFilter(noFilters, 'extra', ['relocation']),
    );
    const withoutAgencies = parseFilters({ extra: 'no_agency' });

    assert.equal(relocation, 'extra=relocation');
    assert.deepEqual(
      filterPillsOf(parseFilters(searchOf(relocation))).map(
        ({ label }) => label,
      ),
      ['Релокация'],
    );
    assert.deepEqual(
      filterPillsOf(withoutAgencies).map(({ label }) => label),
      ['Без кадровых агентств'],
    );
  });

  test('С10. Компания', () => {
    const options =
      vacancyFiltersOf(companies).find(({ param }) => param === 'company')
        ?.options ?? [];
    const query = serializeFilters(
      withFilter(noFilters, 'company', [companyId]),
    );

    assert.deepEqual(countedOptionsOf(options, [], { [companyId]: 2 }), [
      { value: companyId, label: 'Quokkasoft', count: 2, disabled: false },
    ]);
    assert.equal(query, `company=${companyId}`);
    assert.deepEqual(parseFilters(searchOf(query)).company, [companyId]);
  });

  test('С13. Переключатель страниц хранит фильтры', () => {
    const filters = parseFilters({ grade: 'senior' });
    const href = pageHref(serializeFilters(filters), 2);

    assert.equal(href, '?grade=senior&page=2');
    assert.deepEqual(parseFilters(searchOf(href)).grade, ['senior']);
  });
});
