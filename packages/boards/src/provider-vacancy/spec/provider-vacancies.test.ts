import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { parse, tables } from '../../parser/spec/parser.test-utils.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  createBoardWithVacancies,
  modelAnswer,
  providerVacanciesOf,
  updateProviderVacancy,
} from '../../spec/provider-vacancy.test-utils.ts';
import { boardVacancy } from '../../spec/schedule.test-utils.ts';
import { ProviderVacancies } from '../provider-vacancies.ts';

const CLOSED_AT = new Date('2026-12-02T00:00:00Z');

describe('ProviderVacancies.upsert', () => {
  test('a board larger than one insert part is written whole and counted across parts', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const providerVacancies = yield* ProviderVacancies;
        const { boardId } = yield* createBoardWithVacancies([]);
        const externalIds = Array.from({ length: 250 }, (_, index) =>
          String(index).padStart(3, '0'),
        );
        const jobs = externalIds.map((id) => boardVacancy(id, `Job ${id}`));

        const first = yield* providerVacancies.upsert(boardId, jobs);
        const rows = yield* providerVacanciesOf(boardId);
        assert.equal(first.inserted, 250);
        assert.equal(first.changed, 0);
        assert.equal(rows.length, 250);
        assert.deepEqual(
          first.pending.map((row) => row.id).toSorted(),
          rows.map((row) => row.id).toSorted(),
        );

        const closedInMiddlePart = rows[150];
        assert.ok(closedInMiddlePart !== undefined);
        yield* parse(closedInMiddlePart.id, () =>
          Effect.succeed(modelAnswer()),
        );
        yield* updateProviderVacancy(closedInMiddlePart.id, {
          closedAt: CLOSED_AT,
        });
        const parsedRow = (yield* providerVacanciesOf(boardId)).find(
          (row) => row.id === closedInMiddlePart.id,
        );
        assert.ok(typeof parsedRow?.vacancyId === 'string');
        const second = yield* providerVacancies.upsert(
          boardId,
          jobs.map((job) =>
            job.externalId === '249' ? boardVacancy('249', 'Renamed') : job,
          ),
        );
        const secondRows = yield* providerVacanciesOf(boardId);

        assert.equal(second.inserted, 0);
        assert.equal(second.changed, 1);
        assert.equal(secondRows.length, 250);
        assert.equal(secondRows[249]?.title, 'Renamed');
        assert.equal(secondRows[150]?.closedAt, null);
        assert.deepEqual(second.reopenedVacancyIds, [parsedRow.vacancyId]);
        assert.deepEqual(
          second.pending.map((row) => row.id).toSorted(),
          rows
            .filter((row) => row.id !== closedInMiddlePart.id)
            .map((row) => row.id)
            .toSorted(),
        );
      }).pipe(Effect.provide(tables)),
    );
  });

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
