import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import type { SearchQuery } from '../types.ts';
import { Vacancies } from '../vacancies.ts';
import { newVacancy, noFilters, testVacancies } from './vacancy.test-utils.ts';

const saveVacancy = Effect.fn('saveVacancy')(function* (
  title: string,
  postedAt: string = '2026-12-01T10:00:00Z',
  sourceDescription: string = newVacancy.sourceDescription,
  skills: readonly string[] = newVacancy.fields.skills.map(({ raw }) => raw),
) {
  const vacancyService = yield* Vacancies;
  return yield* vacancyService.save(
    {
      ...newVacancy,
      postedAt: new Date(postedAt),
      sourceDescription,
      fields: {
        ...newVacancy.fields,
        title,
        skills: skills.map((raw) => ({ raw, required: true })),
      },
    },
    null,
  );
});

const search = Effect.fn('search')(function* (
  q: string,
  options: Partial<Omit<SearchQuery, 'q'>> = {},
) {
  const vacancyService = yield* Vacancies;
  return yield* vacancyService.list(noFilters, 1, {
    q,
    in: 'all',
    sort: 'relevance',
    ...options,
  });
});

const searchedIds = Effect.fn('searchedIds')(function* (
  q: string,
  options: Partial<Omit<SearchQuery, 'q'>> = {},
) {
  const page = yield* search(q, options);
  return page.vacancies.map(({ id }) => id);
});

const saveGraded = Effect.fn('saveGraded')(function* (
  title: string,
  seniority: 'junior' | 'senior',
) {
  const vacancyService = yield* Vacancies;
  return yield* vacancyService.save(
    {
      ...newVacancy,
      fields: { ...newVacancy.fields, title, seniorities: [seniority] },
    },
    null,
  );
});

describe('Vacancies.list: поиск', () => {
  test('С1. Запрос находит вакансию', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const kafkaId = yield* saveVacancy('Kafka Engineer');
        yield* saveVacancy('Frontend Developer');

        const page = yield* search('kafka');

        assert.equal(page.total, 1);
        assert.deepEqual(
          page.vacancies.map(({ id, titleParts }) => ({ id, titleParts })),
          [
            {
              id: kafkaId,
              titleParts: [
                { text: 'Kafka', match: true },
                { text: ' Engineer', match: false },
              ],
            },
          ],
        );
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С2. Название важнее текста', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const inTitleId = yield* saveVacancy(
          'Kafka Engineer',
          '2026-12-01T10:00:00Z',
        );
        const inTextId = yield* saveVacancy(
          'Backend Engineer',
          '2026-12-05T10:00:00Z',
          'We stream events through Kafka. Kafka is everywhere: Kafka, Kafka, Kafka.',
        );
        const inSkillsId = yield* saveVacancy(
          'Data Engineer',
          '2026-12-05T10:00:00Z',
          'We stream events through Kafka, Flink and Spark.',
          [
            'Kafka',
            'Flink',
            'Spark',
            'Kafka Streams',
            'Flink SQL',
            'Spark SQL',
          ],
        );

        assert.deepEqual(yield* searchedIds('kafka'), [
          inTitleId,
          inSkillsId,
          inTextId,
        ]);
        assert.deepEqual(yield* searchedIds('kafka or flink or spark'), [
          inTitleId,
          inSkillsId,
          inTextId,
        ]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С3. При равной релевантности — свежее', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const olderId = yield* saveVacancy(
          'Kafka Engineer',
          '2026-12-01T10:00:00Z',
        );
        const newerId = yield* saveVacancy(
          'Kafka Engineer',
          '2026-12-05T10:00:00Z',
        );

        assert.deepEqual(yield* searchedIds('kafka'), [newerId, olderId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С4. Слова через пробел — «и»', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const djangoId = yield* saveVacancy('Python Django Developer');
        yield* saveVacancy('Python Developer');

        assert.deepEqual(yield* searchedIds('python django'), [djangoId]);
        assert.deepEqual(yield* searchedIds('python and django'), [djangoId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С5. `or` — «или»', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const reactId = yield* saveVacancy('React Developer');
        const vueId = yield* saveVacancy('Vue Developer');
        yield* saveVacancy('Angular Developer');
        const expected = [reactId, vueId].toSorted();

        assert.deepEqual(
          (yield* searchedIds('react or vue')).toSorted(),
          expected,
        );
        assert.deepEqual(
          (yield* searchedIds('react OR vue')).toSorted(),
          expected,
        );
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С6. Минус — «без»', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        yield* saveVacancy('Python Django Developer');
        const pythonId = yield* saveVacancy('Python Developer');

        assert.deepEqual(yield* searchedIds('python -django'), [pythonId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С7. Кавычки — точная фраза', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const dataId = yield* saveVacancy('Data Engineer');
        const platformId = yield* saveVacancy('Data Platform Engineer');

        assert.deepEqual(yield* searchedIds('"data engineer"'), [dataId]);
        assert.deepEqual(yield* searchedIds('engineer -"data engineer"'), [
          platformId,
        ]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С8. `or` делит весь запрос', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const ids = [
          yield* saveVacancy('Python Django'),
          yield* saveVacancy('Python Flask'),
          yield* saveVacancy('Ruby Flask'),
        ];

        assert.deepEqual(
          (yield* searchedIds('python django or flask')).toSorted(),
          ids.toSorted(),
        );
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С9. Формы слова и регистр не важны', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const russianId = yield* saveVacancy('Ведущий разработчик');
        const englishId = yield* saveVacancy('Senior Developers Wanted');

        const developers = yield* search('DEVELOPER');

        assert.deepEqual(yield* searchedIds('разработчика'), [russianId]);
        assert.deepEqual(
          developers.vacancies.map(({ id, titleParts }) => ({
            id,
            titleParts,
          })),
          [
            {
              id: englishId,
              titleParts: [
                { text: 'Senior ', match: false },
                { text: 'Developers', match: true },
                { text: ' Wanted', match: false },
              ],
            },
          ],
        );
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С10. Пустой и бессмысленный запрос', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        yield* saveVacancy('Kafka Engineer');
        yield* saveVacancy('Frontend Developer');

        const withoutSearch = yield* vacancyService.list(noFilters, 1);
        const blank = yield* search('   ');
        const stopWord = yield* search('the');
        const signs = yield* search('+++');

        assert.equal(withoutSearch.total, 2);
        assert.deepEqual(blank, withoutSearch);
        assert.deepEqual(stopWord, { vacancies: [], total: 0 });
        assert.deepEqual(signs, { vacancies: [], total: 0 });
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С11. Только в названии', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const frontendId = yield* saveVacancy('Frontend Developer');
        const backendId = yield* saveVacancy(
          'Backend Developer',
          '2026-12-01T10:00:00Z',
          'You will pair with the frontend team every week.',
        );

        assert.deepEqual(yield* searchedIds('frontend', { in: 'title' }), [
          frontendId,
        ]);
        assert.deepEqual(yield* searchedIds('frontend', { in: 'all' }), [
          frontendId,
          backendId,
        ]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С12. Запрос и фильтры вместе', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies;
        const seniorKafkaId = yield* saveGraded('Kafka Engineer', 'senior');
        yield* saveGraded('Kafka Engineer', 'junior');
        yield* saveGraded('Frontend Developer', 'senior');
        const seniors = { ...noFilters, grade: ['senior' as const] };

        const page = yield* vacancyService.list(seniors, 1, {
          q: 'kafka',
          in: 'all',
          sort: 'relevance',
        });
        const facets = yield* vacancyService.facets(seniors, {
          q: 'kafka',
          in: 'all',
        });
        const withoutSearch = yield* vacancyService.facets(seniors);

        assert.equal(page.total, 1);
        assert.deepEqual(
          page.vacancies.map(({ id }) => id),
          [seniorKafkaId],
        );
        assert.equal(facets.grade['senior'], 1);
        assert.equal(facets.grade['junior'], 1);
        assert.equal(withoutSearch.grade['senior'], 2);
        assert.equal(withoutSearch.grade['junior'], 1);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С14. Выбор сортировки', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const inTitleId = yield* saveVacancy(
          'Kafka Engineer',
          '2026-12-01T10:00:00Z',
        );
        const newerId = yield* saveVacancy(
          'Backend Engineer',
          '2026-12-05T10:00:00Z',
          'We stream events through Kafka.',
        );

        assert.deepEqual(yield* searchedIds('kafka', { sort: 'relevance' }), [
          inTitleId,
          newerId,
        ]);
        assert.deepEqual(yield* searchedIds('kafka', { sort: 'new' }), [
          newerId,
          inTitleId,
        ]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С15. C++ не путается с C', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const cppId = yield* saveVacancy('Senior C++ Engineer');
        const cId = yield* saveVacancy('C Developer');
        const csharpId = yield* saveVacancy('C# Developer');

        const cpp = yield* search('c++');

        assert.deepEqual(
          cpp.vacancies.map(({ id, titleParts }) => ({ id, titleParts })),
          [
            {
              id: cppId,
              titleParts: [
                { text: 'Senior ', match: false },
                { text: 'C++', match: true },
                { text: ' Engineer', match: false },
              ],
            },
          ],
        );
        assert.deepEqual(yield* searchedIds('c#'), [csharpId]);
        assert.deepEqual(
          (yield* searchedIds('developer -c++')).toSorted(),
          [cId, csharpId].toSorted(),
        );
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С16. React.js находится по `react`', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const reactId = yield* saveVacancy('Frontend (React.js)');
        const highlighted = {
          id: reactId,
          titleParts: [
            { text: 'Frontend (', match: false },
            { text: 'React.js', match: true },
            { text: ')', match: false },
          ],
        };

        const react = yield* search('react');
        const reactJs = yield* search('react.js');

        assert.deepEqual(
          react.vacancies.map(({ id, titleParts }) => ({ id, titleParts })),
          [highlighted],
        );
        assert.deepEqual(
          reactJs.vacancies.map(({ id, titleParts }) => ({ id, titleParts })),
          [highlighted],
        );
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С17. Слова через косую черту находятся по частям', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const sqlId = yield* saveVacancy('Oracle PL/SQL Developer');
        const devopsId = yield* saveVacancy('DevOps (CI/CD)');

        assert.deepEqual(yield* searchedIds('sql'), [sqlId]);
        assert.deepEqual(yield* searchedIds('ci'), [devopsId]);
        assert.deepEqual(yield* searchedIds('ci/cd'), [devopsId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });

  test('С18. .NET не путается со словом net', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const dotnetId = yield* saveVacancy('.NET Developer');
        yield* saveVacancy(
          'Sales Manager',
          '2026-12-01T10:00:00Z',
          'We pay a competitive net salary.',
        );

        assert.deepEqual(yield* searchedIds('.net'), [dotnetId]);
      }).pipe(Effect.provide(testVacancies)),
    );
  });
});
