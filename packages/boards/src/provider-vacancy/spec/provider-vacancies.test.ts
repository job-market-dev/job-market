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
  test('a repeated upsert with the same content hash updates raw but not the parsing state', async () => {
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

        const sameContent = {
          ...boardVacancy('1', 'Engineer'),
          raw: { id: '1', updated: true },
        };
        yield* providerVacancies.upsert(boardId, [
          sameContent,
          boardVacancy('2', 'Designer'),
        ]);
        const secondRun = yield* providerVacanciesOf(boardId);

        assert.deepEqual(
          secondRun.map((row) => row.id),
          firstRun.map((row) => row.id),
        );
        const [updated] = secondRun;
        assert.ok(updated !== undefined);
        assert.deepEqual(updated.raw, sameContent.raw);
        assert.equal(updated.contentHash, firstRun[0]?.contentHash);
        assert.equal(updated.status, 'failed');
        assert.equal(updated.attempts, 5);
        assert.equal(updated.lastError, 'model timeout');
        assert.equal(updated.vacancyId, null);
      }).pipe(Effect.provide(ProviderVacancies.layerWithoutDependencies)),
    );
  });

  test('counts new and changed rows apart and returns every row still pending with its hash', async () => {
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
        const [renamedEngineer, , manager] =
          yield* providerVacanciesOf(boardId);

        assert.ok(renamedEngineer !== undefined && manager !== undefined);
        assert.deepEqual([first.inserted, first.changed], [2, 0]);
        assert.deepEqual(
          first.pending.map((row) => row.id).toSorted(),
          [engineer.id, designer.id].toSorted(),
        );
        assert.deepEqual([second.inserted, second.changed], [1, 1]);
        assert.deepEqual(
          second.pending.toSorted((a, b) => a.id.localeCompare(b.id)),
          [
            {
              id: renamedEngineer.id,
              contentHash: renamedEngineer.contentHash,
            },
            { id: manager.id, contentHash: manager.contentHash },
          ].toSorted((a, b) => a.id.localeCompare(b.id)),
        );
      }).pipe(Effect.provide(ProviderVacancies.layerWithoutDependencies)),
    );
  });
});
