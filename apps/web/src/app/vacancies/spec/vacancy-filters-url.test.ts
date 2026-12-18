import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { serializePage } from '../../page-href.ts';
import {
  VACANCY_FILTERS,
  countedOptionsOf,
  filterPillsOf,
  loadVacancySearch,
  searchSortOptionsOf,
  serializeSearch,
  vacancyFiltersOf,
} from '../vacancy-filters-url.ts';

const companyId = '00000000-0000-4000-8000-0000000000c0';

const companies = [{ id: companyId, name: 'Quokkasoft' }];

function optionsOf(param: string): (typeof VACANCY_FILTERS)[number]['options'] {
  return VACANCY_FILTERS.find((entry) => entry.param === param)?.options ?? [];
}

function filtersOf(href: string) {
  const { page: _page, ...filters } = loadVacancySearch(href);
  return filters;
}

const NO_FILTERS = filtersOf('');

describe('vacancy-filters-url', () => {
  test('С3. Фильтр даты', () => {
    const query = serializeSearch({ posted: ['7d'] });
    const filters = filtersOf(query);

    assert.equal(query, '?posted=7d');
    assert.deepEqual(filters, { ...NO_FILTERS, posted: ['7d'] });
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
    const filters = filtersOf('?grade=junior');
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
    const search = loadVacancySearch(
      `?posted=7d&grade=senior&company=${companyId}&page=3`,
    );
    const pills = filterPillsOf(search, companies);
    const gradePill = pills.find(({ label }) => label === 'Senior');
    const afterGrade = filtersOf(
      serializeSearch({
        ...search,
        grade: search.grade.filter((grade) => grade !== 'senior'),
        page: null,
      }),
    );

    assert.deepEqual(
      pills.map(({ label }) => label),
      ['Senior', 'Quokkasoft', 'За неделю'],
    );
    assert.deepEqual(gradePill?.rest, []);
    assert.deepEqual(afterGrade, {
      ...NO_FILTERS,
      company: [companyId],
      posted: ['7d'],
    });
    assert.equal(serializeSearch(NO_FILTERS), '');
  });

  test('С4. Внутри фильтра «или», между фильтрами «и»', () => {
    const query = serializeSearch({
      grade: ['middle', 'junior'],
      workplace: ['remote'],
    });

    assert.equal(query, '?grade=middle,junior&workplace=remote');
    assert.deepEqual(filtersOf(query), {
      ...NO_FILTERS,
      grade: ['middle', 'junior'],
      workplace: ['remote'],
    });
  });

  test('С3. Фильтр даты: одно значение из нескольких', () => {
    assert.deepEqual(filtersOf('?posted=30d,1d').posted, ['1d']);
    assert.deepEqual(filtersOf('?posted=xyz,7d').posted, ['7d']);
    assert.deepEqual(
      filterPillsOf(filtersOf('?posted=30d,1d')).map(({ label }) => label),
      ['За сутки'],
    );
  });

  test('С12. Мусор в адресе', () => {
    const filters = filtersOf('?posted=xyz&grade=boss&company=123&extra=foo');

    assert.deepEqual(filters, NO_FILTERS);
    assert.equal(serializeSearch(filters), '');
  });

  test('С9. Дополнительно', () => {
    const relocation = serializeSearch({ extra: ['relocation'] });
    const withoutAgencies = filtersOf('?extra=no_agency');

    assert.equal(relocation, '?extra=relocation');
    assert.deepEqual(
      filterPillsOf(filtersOf(relocation)).map(({ label }) => label),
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
    const query = serializeSearch({ company: [companyId] });

    assert.deepEqual(countedOptionsOf(options, [], { [companyId]: 2 }), [
      { value: companyId, label: 'Quokkasoft', count: 2, disabled: false },
    ]);
    assert.equal(query, `?company=${companyId}`);
    assert.deepEqual(filtersOf(query).company, [companyId]);
  });

  test('С13. Переключатель страниц хранит фильтры', () => {
    const filters = filtersOf('?grade=senior');
    const base = `/vacancies?${serializeSearch(filters).slice(1)}`;
    const href = serializePage(base, { page: 2 });

    assert.equal(href, '/vacancies?grade=senior&page=2');
    assert.equal(serializePage(base, { page: 1 }), '/vacancies?grade=senior');
    assert.equal(serializePage('/vacancies?', { page: 1 }), '/vacancies');
    assert.deepEqual(loadVacancySearch(new URL(href, 'https://site.test')), {
      ...NO_FILTERS,
      grade: ['senior'],
      page: 2,
    });
  });
});

describe('vacancy-filters-url: поиск', () => {
  test('С10. Пустой и бессмысленный запрос', () => {
    assert.equal(serializeSearch({ q: '   ' }), '');
    assert.equal(loadVacancySearch('?q=%20%20%20').q, '');
  });

  test('С13. Адрес хранит запрос', () => {
    const { sort: _sort, ...third } = loadVacancySearch('?page=3');
    const searched = serializeSearch({ ...third, q: ' kafka ', page: null });
    const second = serializePage(`/vacancies${searched}`, { page: 2 });

    assert.equal(searched, '?q=kafka');
    assert.equal(second, '/vacancies?q=kafka&page=2');
    assert.deepEqual(loadVacancySearch(new URL(second, 'https://site.test')), {
      ...NO_FILTERS,
      q: 'kafka',
      sort: 'relevance',
      page: 2,
    });
  });

  test('С11. Только в названии', () => {
    const inTitle = serializeSearch({ q: 'frontend', in: 'title' });
    const everywhere = serializeSearch({ q: 'frontend', in: 'all' });

    assert.equal(inTitle, '?q=frontend&in=title');
    assert.equal(loadVacancySearch(inTitle).in, 'title');
    assert.equal(everywhere, '?q=frontend');
    assert.equal(loadVacancySearch(everywhere).in, 'all');
    assert.equal(loadVacancySearch('?q=frontend&in=xyz').in, 'all');
  });

  test('С14. Выбор сортировки', () => {
    const searched = loadVacancySearch('?q=kafka');
    const newest = serializeSearch({ ...searched, sort: 'new', page: null });

    assert.equal(searched.sort, 'relevance');
    assert.equal(serializeSearch(searched), '?q=kafka');
    assert.equal(newest, '?q=kafka&sort=new');
    assert.equal(loadVacancySearch(newest).sort, 'new');
    assert.equal(loadVacancySearch('?sort=relevance').sort, 'new');
    assert.equal(loadVacancySearch('?sort=xyz').sort, 'new');
    assert.equal(serializeSearch({ sort: 'new' }), '');
    assert.equal(serializeSearch({ sort: 'relevance' }), '');
    assert.deepEqual(
      searchSortOptionsOf('').map(({ value }) => value),
      ['new'],
    );
    assert.deepEqual(
      searchSortOptionsOf('kafka').map(({ value }) => value),
      ['relevance', 'new'],
    );
  });
});
