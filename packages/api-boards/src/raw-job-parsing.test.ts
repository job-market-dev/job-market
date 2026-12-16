import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Layer } from 'effect';
import { AiError } from 'effect/ai';

import { runInRolledBackTransaction } from './db.test-utils.ts';
import { RawJobExtractor } from './raw-job-extractor.ts';
import { runRawJobParsing } from './raw-job-parsing.ts';
import {
  createBoardWithJobs,
  extractLinkedByParallelRun,
  modelAnswer,
  rawJobsOf,
  vacanciesOfCompany,
} from './raw-job.test-utils.ts';

type ExtractRawJob = Parameters<typeof RawJobExtractor.of>[0]['extract'];

function runParsing(extract: ExtractRawJob) {
  const extractor = Layer.succeed(
    RawJobExtractor,
    RawJobExtractor.of({ extract }),
  );
  return runRawJobParsing().pipe(Effect.provide(extractor));
}

describe('runRawJobParsing', () => {
  test('writes a vacancy for a pending raw job and links the row to it', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithJobs(['Engineer']);

        let offeredOccupationIds: readonly string[] = [];
        const run = yield* runParsing((_rawJob, occupationLeaves) => {
          offeredOccupationIds = occupationLeaves.map((leaf) => leaf.id);
          return Effect.succeed(
            modelAnswer({ experienceYearsMin: 3, occupationId: 'backend' }),
          );
        });

        const [row] = yield* rawJobsOf(boardId);
        const [vacancy, ...others] = yield* vacanciesOfCompany(companyId);
        assert.ok(row !== undefined && vacancy !== undefined);
        assert.equal(others.length, 0);
        assert.deepEqual(run, { done: 1, failed: 0, skipped: 0 });
        assert.equal(row.status, 'done');
        assert.equal(row.vacancyId, vacancy.id);
        assert.equal(row.attempts, 1);
        assert.ok(row.processedAt !== null);
        assert.equal(row.lastError, null);
        assert.equal(vacancy.source, 'api');
        assert.equal(vacancy.sourceUrl, row.url);
        assert.equal(vacancy.sourceName, 'Parse test board');
        assert.equal(
          vacancy.postedAt.toISOString(),
          row.publishedAt.toISOString(),
        );
        assert.equal(vacancy.title, 'Engineer');
        assert.equal(vacancy.company, 'Parse test company');
        assert.ok(offeredOccupationIds.includes('backend'));
        assert.equal(vacancy.occupationId, 'backend');
        assert.equal(vacancy.experienceYearsMin, 3);
        assert.equal(vacancy.salarySource, 'text');
        assert.deepEqual(vacancy.locations, ['Berlin, Germany']);
        assert.equal(vacancy.isRemoteFromAnywhere, false);
        assert.equal(vacancy.duplicateOfId, null);
      }),
    );
  });

  test('a failed extraction marks only its row failed, the others are parsed', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithJobs([
          'Engineer',
          'Designer',
        ]);

        const run = yield* runParsing((rawJob) =>
          rawJob.title === 'Designer'
            ? Effect.fail(
                AiError.make({
                  module: 'test',
                  method: 'generateObject',
                  reason: new AiError.StructuredOutputError({
                    description: 'answer does not match the schema',
                    responseText: '{}',
                  }),
                }),
              )
            : Effect.succeed(modelAnswer()),
        );

        const [engineer, designer] = yield* rawJobsOf(boardId);
        assert.deepEqual(run, { done: 1, failed: 1, skipped: 0 });
        assert.ok(engineer !== undefined && designer !== undefined);
        assert.equal(engineer.status, 'done');
        assert.equal(designer.status, 'failed');
        assert.match(
          designer.lastError ?? '',
          /answer does not match the schema/u,
        );
        assert.equal(designer.attempts, 1);
        assert.equal(designer.vacancyId, null);
        assert.equal((yield* vacanciesOfCompany(companyId)).length, 1);
      }),
    );
  });

  test('a raw job linked by a parallel run keeps its vacancy and gets no second one', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithJobs(['Engineer']);

        const run = yield* runParsing(yield* extractLinkedByParallelRun());

        const [row] = yield* rawJobsOf(boardId);
        const parsed = yield* vacanciesOfCompany(companyId);
        assert.ok(row !== undefined);
        assert.deepEqual(run, { done: 0, failed: 0, skipped: 1 });
        assert.equal(parsed.length, 1);
        assert.equal(row.vacancyId, parsed[0]?.id);
        assert.equal(row.attempts, 1);
      }),
    );
  });

  test('a model outage stops the run and leaves the rows pending', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithJobs(['Engineer']);

        yield* Effect.flip(
          runParsing(() =>
            Effect.fail(
              AiError.make({
                module: 'test',
                method: 'generateObject',
                reason: new AiError.AuthenticationError({ kind: 'InvalidKey' }),
              }),
            ),
          ),
        );

        const [row] = yield* rawJobsOf(boardId);
        assert.ok(row !== undefined);
        assert.equal(row.status, 'pending');
        assert.equal(row.attempts, 0);
      }),
    );
  });
});
