import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  createBoardWithVacancies,
  providerVacanciesOf,
  updateProviderVacancy,
} from '../../spec/provider-vacancy.test-utils.ts';
import { boardVacancy } from '../../spec/schedule.test-utils.ts';
import { ProviderVacancies } from '../provider-vacancies.ts';

describe('ProviderVacancies.upsert', () => {
  test('a repeated upsert updates the rows of the board but not their parsing state', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const providerVacancies = yield* ProviderVacancies;
        const { boardId } = yield* createBoardWithVacancies([]);

        yield* providerVacancies.upsert(boardId, [
          boardVacancy('1', 'Engineer'),
          boardVacancy('2', 'Designer'),
        ]);
        const firstRun = yield* providerVacanciesOf(boardId);
        assert.deepEqual(
          firstRun.map((row) => [row.externalId, row.title, row.status]),
          [
            ['1', 'Engineer', 'pending'],
            ['2', 'Designer', 'pending'],
          ],
        );

        yield* updateProviderVacancy(firstRun[0]?.id ?? '', {
          status: 'failed',
          attempts: 5,
          lastError: 'model timeout',
        });

        const renamed = boardVacancy('1', 'Senior Engineer');
        yield* providerVacancies.upsert(boardId, [
          renamed,
          boardVacancy('2', 'Designer'),
        ]);
        const secondRun = yield* providerVacanciesOf(boardId);

        assert.deepEqual(
          secondRun.map((row) => row.id),
          firstRun.map((row) => row.id),
        );
        const [updated] = secondRun;
        assert.ok(updated !== undefined);
        assert.equal(updated.title, 'Senior Engineer');
        assert.equal(updated.contentHash, renamed.contentHash);
        assert.equal(updated.status, 'failed');
        assert.equal(updated.attempts, 5);
        assert.equal(updated.lastError, 'model timeout');
        assert.equal(updated.vacancyId, null);
      }).pipe(Effect.provide(ProviderVacancies.layerWithoutDependencies)),
    );
  });

  test('counts only rows new to the board as inserted and returns every row still pending', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const providerVacancies = yield* ProviderVacancies;
        const { boardId } = yield* createBoardWithVacancies([]);

        const first = yield* providerVacancies.upsert(boardId, [
          boardVacancy('1', 'Engineer'),
          boardVacancy('2', 'Designer'),
        ]);
        const [engineer, designer] = yield* providerVacanciesOf(boardId);
        assert.ok(engineer !== undefined && designer !== undefined);
        yield* updateProviderVacancy(designer.id, {
          status: 'failed',
          lastError: 'model timeout',
        });

        const second = yield* providerVacancies.upsert(boardId, [
          boardVacancy('1', 'Senior Engineer'),
          boardVacancy('2', 'Designer'),
          boardVacancy('3', 'Manager'),
        ]);
        const manager = (yield* providerVacanciesOf(boardId)).find(
          (row) => row.externalId === '3',
        );

        assert.ok(manager !== undefined);
        assert.equal(first.inserted, 2);
        assert.deepEqual(
          first.pendingIds.toSorted(),
          [engineer.id, designer.id].toSorted(),
        );
        assert.equal(second.inserted, 1);
        assert.deepEqual(
          second.pendingIds.toSorted(),
          [engineer.id, manager.id].toSorted(),
        );
      }).pipe(Effect.provide(ProviderVacancies.layerWithoutDependencies)),
    );
  });
});
