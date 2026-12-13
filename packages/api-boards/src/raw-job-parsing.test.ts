import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { saveVacancy } from '@job-market/vacancies';
import { Effect, Layer } from 'effect';
import { AiError } from 'effect/ai';

import { RawJobExtractor } from './raw-job-extractor.ts';
import { runRawJobParsing } from './raw-job-parsing.ts';
import {
  createBoardWithJobs,
  deleteCreatedBoards,
  modelAnswer,
  noPlaces,
  rawJobsOf,
  runOnTestDb,
  vacanciesOfCompany,
} from './raw-job.test-utils.ts';
import { linkRawJob } from './raw-job.ts';
import { vacancyDraftOf } from './vacancy-draft.ts';

type ExtractRawJob = Parameters<typeof RawJobExtractor.of>[0]['extract'];

after(deleteCreatedBoards);

function runParsing(extract: ExtractRawJob) {
  const extractor = Layer.succeed(
    RawJobExtractor,
    RawJobExtractor.of({ extract }),
  );
  return runOnTestDb(runRawJobParsing().pipe(Effect.provide(extractor)));
}

describe('runRawJobParsing', () => {
  test('writes a vacancy for a pending raw job and links the row to it', async () => {
    const { boardId, companyId } = await createBoardWithJobs(['Engineer']);

    let offeredOccupationIds: readonly string[] = [];
    const run = await runParsing((_rawJob, occupationLeaves) => {
      offeredOccupationIds = occupationLeaves.map((leaf) => leaf.id);
      return Effect.succeed(
        modelAnswer({ experienceYearsMin: 3, occupationId: 'backend' }),
      );
    });

    const [row] = await rawJobsOf(boardId);
    const [vacancy, ...others] = await vacanciesOfCompany(companyId);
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
    assert.equal(vacancy.postedAt.toISOString(), row.publishedAt.toISOString());
    assert.equal(vacancy.title, 'Engineer');
    assert.equal(vacancy.company, 'Parse test company');
    assert.ok(offeredOccupationIds.includes('backend'));
    assert.equal(vacancy.occupationId, 'backend');
    assert.equal(vacancy.experienceYearsMin, 3);
    assert.equal(vacancy.salarySource, 'text');
    assert.deepEqual(vacancy.locations, ['Berlin, Germany']);
    assert.equal(vacancy.isRemoteFromAnywhere, false);
    assert.equal(vacancy.duplicateOfId, null);
  });

  test('a failed extraction marks only its row failed, the others are parsed', async () => {
    const { boardId, companyId } = await createBoardWithJobs([
      'Engineer',
      'Designer',
    ]);

    const run = await runParsing((rawJob) =>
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

    const [engineer, designer] = await rawJobsOf(boardId);
    assert.deepEqual(run, { done: 1, failed: 1, skipped: 0 });
    assert.ok(engineer !== undefined && designer !== undefined);
    assert.equal(engineer.status, 'done');
    assert.equal(designer.status, 'failed');
    assert.match(designer.lastError ?? '', /answer does not match the schema/u);
    assert.equal(designer.attempts, 1);
    assert.equal(designer.vacancyId, null);
    assert.equal((await vacanciesOfCompany(companyId)).length, 1);
  });

  test('a raw job linked by a parallel run keeps its vacancy and gets no second one', async () => {
    const { boardId, companyId } = await createBoardWithJobs(['Engineer']);

    const run = await runParsing((rawJob) =>
      Effect.promise(() =>
        runOnTestDb(
          Effect.gen(function* () {
            const vacancyId = yield* saveVacancy(
              vacancyDraftOf(rawJob, modelAnswer(), noPlaces),
            );
            yield* linkRawJob(rawJob.id, vacancyId);
          }),
        ),
      ).pipe(Effect.as(modelAnswer())),
    );

    const [row] = await rawJobsOf(boardId);
    const parsed = await vacanciesOfCompany(companyId);
    assert.ok(row !== undefined);
    assert.deepEqual(run, { done: 0, failed: 0, skipped: 1 });
    assert.equal(parsed.length, 1);
    assert.equal(row.vacancyId, parsed[0]?.id);
    assert.equal(row.attempts, 1);
  });

  test('a model outage stops the run and leaves the rows pending', async () => {
    const { boardId } = await createBoardWithJobs(['Engineer']);

    await assert.rejects(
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

    const [row] = await rawJobsOf(boardId);
    assert.ok(row !== undefined);
    assert.equal(row.status, 'pending');
    assert.equal(row.attempts, 0);
  });
});
