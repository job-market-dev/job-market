import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Vacancies } from '@job-market/vacancies';
import { Effect, Layer } from 'effect';

import { newVacancyOf } from '../../parser/internal/new-vacancy.ts';
import { ProviderVacancies } from '../../provider-vacancy/provider-vacancies.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import { testVacancies } from '../../spec/poll.test-utils.ts';
import {
  clearSearchVector,
  createBoardWithVacancies,
  modelAnswer,
  providerVacanciesOf,
  providerVacancyToParse,
  searchVectorTextOf,
  updateProviderVacancy,
  vacancyMatchesSearch,
  vacancyUpdatedAtOf,
} from '../../spec/provider-vacancy.test-utils.ts';
import { SearchReindex } from '../search-reindex.ts';

const searchReindex = SearchReindex.layerWithoutDependencies.pipe(
  Layer.provide(
    Layer.mergeAll(ProviderVacancies.layerWithoutDependencies, testVacancies),
  ),
);

describe('SearchReindex.run', () => {
  test('перестраивает индекс вакансий разобранных строк из их текста, pending и failed пропускает, повторный вызов ничего не меняет', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const vacancyService = yield* Vacancies.Vacancies;
        const reindex = yield* SearchReindex;
        const { boardId, companyId } = yield* createBoardWithVacancies([
          'Done',
          'Pending',
          'Failed',
        ]);
        const rows = yield* providerVacanciesOf(boardId);
        const vacancyIds = yield* Effect.forEach(
          rows,
          (row) =>
            vacancyService.save(
              newVacancyOf(
                providerVacancyToParse({
                  ...row,
                  companyId,
                  content: 'Old text.',
                }),
                modelAnswer({ skills: [{ raw: 'Terraform', required: true }] }),
              ),
              null,
            ),
          { concurrency: 1 },
        );
        const [doneId, pendingId, failedId] = vacancyIds;
        assert.ok(
          doneId !== undefined &&
            pendingId !== undefined &&
            failedId !== undefined,
        );
        const [doneRow, pendingRow, failedRow] = rows;
        assert.ok(
          doneRow !== undefined &&
            pendingRow !== undefined &&
            failedRow !== undefined,
        );
        const newContent = 'We write C++ every day.';
        yield* updateProviderVacancy(doneRow.id, {
          status: 'done',
          vacancyId: doneId,
          content: newContent,
        });
        yield* updateProviderVacancy(pendingRow.id, {
          status: 'pending',
          vacancyId: pendingId,
          content: newContent,
        });
        yield* updateProviderVacancy(failedRow.id, {
          status: 'failed',
          lastError: 'model timeout',
          vacancyId: failedId,
          content: newContent,
        });
        yield* Effect.forEach(vacancyIds, clearSearchVector, {
          concurrency: 1,
        });

        const updatedAtBefore = yield* vacancyUpdatedAtOf(doneId);

        const first = yield* reindex.run();
        const afterFirst = yield* searchVectorTextOf(doneId);
        const updatedAtAfterFirst = yield* vacancyUpdatedAtOf(doneId);
        const second = yield* reindex.run();

        assert.deepEqual(first, { vacancies: 1 });
        assert.deepEqual(second, { vacancies: 1 });
        assert.equal(yield* searchVectorTextOf(doneId), afterFirst);
        assert.deepEqual(updatedAtAfterFirst, updatedAtBefore);
        assert.deepEqual(yield* vacancyUpdatedAtOf(doneId), updatedAtBefore);
        assert.equal(yield* vacancyMatchesSearch(doneId, 'cplusplus'), true);
        assert.equal(yield* vacancyMatchesSearch(doneId, 'terraform'), true);
        assert.equal(yield* vacancyMatchesSearch(doneId, 'done'), true);
        assert.equal(yield* searchVectorTextOf(pendingId), '');
        assert.equal(yield* searchVectorTextOf(failedId), '');
      }).pipe(Effect.provide(Layer.merge(searchReindex, testVacancies))),
    );
  });
});
