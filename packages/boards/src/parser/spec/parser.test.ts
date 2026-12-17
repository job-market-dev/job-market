import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db } from '@job-market/database';
import { Effect } from 'effect';
import { AiError } from 'effect/ai';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  greenhouseJob,
  pollBoard,
  pollingDuringExtract,
} from '../../spec/poll.test-utils.ts';
import {
  createBoardWithVacancies,
  extractLinkedByParallelRun,
  modelAnswer,
  providerVacanciesOf,
  updateProviderVacancy,
  vacanciesOfCompany,
  vacancyLocationRawsOf,
  vacancyMatchesSearch,
  vacancySkillsOf,
} from '../../spec/provider-vacancy.test-utils.ts';
import { parse, tables } from './parser.test-utils.ts';

function aiError(reason: AiError.AiError['reason']) {
  return AiError.make({ module: 'test', method: 'generateObject', reason });
}

const lisbon = {
  raw: 'Lisbon, Portugal',
  country: 'Portugal',
  city: 'Lisbon',
  region: null,
  remote: false,
};

const answerNotBySchema = aiError(
  new AiError.StructuredOutputError({
    description: 'answer does not match the schema',
    responseText: '{}',
  }),
);

describe('Parser.parse', () => {
  test('writes a vacancy for a pending row and links the row to it', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([
          'Engineer',
        ]);
        const [pending] = yield* providerVacanciesOf(boardId);
        assert.ok(pending !== undefined);

        let offeredOccupationIds: readonly string[] = [];
        const report = yield* parse(pending.id, (_row, occupationLeaves) => {
          offeredOccupationIds = occupationLeaves.map((leaf) => leaf.id);
          return Effect.succeed(
            modelAnswer({ experienceYearsMin: 3, occupationId: 'backend' }),
          );
        });

        const [row] = yield* providerVacanciesOf(boardId);
        const [vacancy, ...others] = yield* vacanciesOfCompany(companyId);
        assert.ok(row !== undefined && vacancy !== undefined);
        assert.equal(others.length, 0);
        assert.equal(report, 'done');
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

  test('С1. Навыки', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([
          'Engineer',
        ]);
        const [pending] = yield* providerVacanciesOf(boardId);
        assert.ok(pending !== undefined);

        const report = yield* parse(pending.id, () =>
          Effect.succeed(
            modelAnswer({
              skills: [
                { raw: 'TypeScript', required: true },
                { raw: 'Kafka', required: false },
              ],
            }),
          ),
        );

        const [vacancy] = yield* vacanciesOfCompany(companyId);
        assert.ok(vacancy !== undefined);
        assert.equal(report, 'done');
        assert.deepEqual(yield* vacancySkillsOf(vacancy.id), [
          { position: 0, raw: 'TypeScript', required: true, skillId: null },
          { position: 1, raw: 'Kafka', required: false, skillId: null },
        ]);
        assert.equal(yield* vacancyMatchesSearch(vacancy.id, 'kafka'), true);
      }),
    );
  });

  test('С2. Изменённая вакансия разбирается заново', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([]);
        yield* pollBoard(boardId, [greenhouseJob(1, 'Engineer')]);
        const [first] = yield* providerVacanciesOf(boardId);
        assert.ok(first !== undefined);
        yield* parse(first.id, () =>
          Effect.succeed(
            modelAnswer({
              summary: 'Первая версия.',
              skills: [{ raw: 'TypeScript', required: true }],
            }),
          ),
        );
        const [parsed] = yield* vacanciesOfCompany(companyId);
        assert.ok(parsed !== undefined);

        yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer', 'About Engineer, now with Kafka'),
        ]);
        const [polled] = yield* providerVacanciesOf(boardId);
        assert.ok(polled !== undefined);
        assert.equal(polled.status, 'pending');
        assert.equal(polled.vacancyId, parsed.id);

        const report = yield* parse(polled.id, () =>
          Effect.succeed(
            modelAnswer({
              summary: 'Вторая версия.',
              places: [lisbon],
              skills: [{ raw: 'Kafka', required: false }],
            }),
          ),
        );

        const [row] = yield* providerVacanciesOf(boardId);
        const [vacancy, ...others] = yield* vacanciesOfCompany(companyId);
        assert.ok(row !== undefined && vacancy !== undefined);
        assert.equal(report, 'done');
        assert.equal(others.length, 0);
        assert.equal(row.status, 'done');
        assert.equal(row.vacancyId, parsed.id);
        assert.equal(vacancy.id, parsed.id);
        assert.equal(vacancy.summary, 'Вторая версия.');
        assert.deepEqual(vacancy.locations, ['Lisbon, Portugal']);
        assert.deepEqual(yield* vacancyLocationRawsOf(vacancy.id), [
          'Lisbon, Portugal',
        ]);
        assert.deepEqual(yield* vacancySkillsOf(vacancy.id), [
          { position: 0, raw: 'Kafka', required: false, skillId: null },
        ]);
      }),
    );
  });

  test('С5. Новая версия во время разбора', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([]);
        yield* pollBoard(boardId, [greenhouseJob(1, 'Engineer')]);
        const [first] = yield* providerVacanciesOf(boardId);
        assert.ok(first !== undefined);
        yield* parse(first.id, () =>
          Effect.succeed(modelAnswer({ summary: 'Первая версия.' })),
        );
        yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer', 'About Engineer, second version'),
        ]);

        const staleReport = yield* parse(
          first.id,
          yield* pollingDuringExtract(
            boardId,
            [greenhouseJob(1, 'Engineer', 'About Engineer, third version')],
            modelAnswer({ summary: 'Вторая версия.' }),
          ),
        );

        const [polled] = yield* providerVacanciesOf(boardId);
        const [unchanged] = yield* vacanciesOfCompany(companyId);
        assert.ok(polled !== undefined && unchanged !== undefined);
        assert.equal(staleReport, 'skipped');
        assert.equal(unchanged.summary, 'Первая версия.');
        assert.equal(polled.status, 'pending');
        assert.equal(polled.vacancyId, unchanged.id);
        assert.match(polled.content, /third version/u);

        const freshReport = yield* parse(first.id, () =>
          Effect.succeed(modelAnswer({ summary: 'Третья версия.' })),
        );

        const [row] = yield* providerVacanciesOf(boardId);
        const [vacancy, ...others] = yield* vacanciesOfCompany(companyId);
        assert.ok(row !== undefined && vacancy !== undefined);
        assert.equal(freshReport, 'done');
        assert.equal(others.length, 0);
        assert.equal(row.status, 'done');
        assert.equal(row.contentHash, polled.contentHash);
        assert.equal(vacancy.id, unchanged.id);
        assert.equal(vacancy.summary, 'Третья версия.');
      }),
    );
  });

  test('a row closed during the parse is skipped and gets no vacancy', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([]);
        yield* pollBoard(boardId, [greenhouseJob(1, 'Engineer')]);
        const [pending] = yield* providerVacanciesOf(boardId);
        assert.ok(pending !== undefined);

        const report = yield* parse(
          pending.id,
          yield* pollingDuringExtract(boardId, [], modelAnswer()),
        );

        const [row] = yield* providerVacanciesOf(boardId);
        assert.ok(row?.closedAt instanceof Date);
        assert.equal(report, 'skipped');
        assert.equal(row.status, 'pending');
        assert.equal(row.vacancyId, null);
        assert.deepEqual(yield* vacanciesOfCompany(companyId), []);
      }),
    );
  });

  test('an answer not by the schema marks the row failed without a vacancy', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([
          'Designer',
        ]);
        const [pending] = yield* providerVacanciesOf(boardId);
        assert.ok(pending !== undefined);

        const report = yield* parse(pending.id, () =>
          Effect.fail(answerNotBySchema),
        );

        const [designer] = yield* providerVacanciesOf(boardId);
        assert.ok(designer !== undefined);
        assert.equal(report, 'failed');
        assert.equal(designer.status, 'failed');
        assert.match(
          designer.lastError ?? '',
          /answer does not match the schema/u,
        );
        assert.equal(designer.attempts, 1);
        assert.equal(designer.vacancyId, null);
        assert.equal((yield* vacanciesOfCompany(companyId)).length, 0);
      }),
    );
  });

  test('a row that is not pending is skipped without calling the model', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies(['Engineer']);
        const [row] = yield* providerVacanciesOf(boardId);
        assert.ok(row !== undefined);
        yield* updateProviderVacancy(row.id, {
          status: 'failed',
          lastError: 'model timeout',
        });

        let modelCalls = 0;
        const report = yield* parse(row.id, () => {
          modelCalls += 1;
          return Effect.succeed(modelAnswer());
        });

        assert.equal(report, 'skipped');
        assert.equal(modelCalls, 0);
      }),
    );
  });

  test('a row linked by a parallel delivery keeps its vacancy and gets no second one', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([
          'Engineer',
        ]);
        const [pending] = yield* providerVacanciesOf(boardId);
        assert.ok(pending !== undefined);

        const report = yield* parse(
          pending.id,
          yield* extractLinkedByParallelRun().pipe(Effect.provide(tables)),
        );

        const [row] = yield* providerVacanciesOf(boardId);
        const parsed = yield* vacanciesOfCompany(companyId);
        assert.ok(row !== undefined);
        assert.equal(report, 'skipped');
        assert.equal(parsed.length, 1);
        assert.equal(row.vacancyId, parsed[0]?.id);
        assert.equal(row.attempts, 1);
      }),
    );
  });

  test('a row linked and made pending again during the parse saves into its vacancy, not a second one', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([
          'Engineer',
        ]);
        const [pending] = yield* providerVacanciesOf(boardId);
        assert.ok(pending !== undefined);
        const db = yield* Db;
        const extractLinked = yield* extractLinkedByParallelRun().pipe(
          Effect.provide(tables),
        );

        const report = yield* parse(pending.id, (providerVacancy) =>
          Effect.gen(function* () {
            const answer = yield* extractLinked(providerVacancy);
            yield* updateProviderVacancy(pending.id, { status: 'pending' });
            return answer;
          }).pipe(Effect.provideService(Db, db), Effect.orDie),
        );

        const [row] = yield* providerVacanciesOf(boardId);
        const parsed = yield* vacanciesOfCompany(companyId);
        assert.ok(row !== undefined);
        assert.equal(report, 'done');
        assert.equal(parsed.length, 1);
        assert.equal(row.vacancyId, parsed[0]?.id);
        assert.equal(row.status, 'done');
      }),
    );
  });

  test('a model outage fails the parse and leaves the row pending', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies(['Engineer']);
        const [pending] = yield* providerVacanciesOf(boardId);
        assert.ok(pending !== undefined);

        yield* Effect.flip(
          parse(pending.id, () =>
            Effect.fail(
              aiError(new AiError.AuthenticationError({ kind: 'InvalidKey' })),
            ),
          ),
        );

        const [row] = yield* providerVacanciesOf(boardId);
        assert.ok(row !== undefined);
        assert.equal(row.status, 'pending');
        assert.equal(row.attempts, 0);
      }),
    );
  });

  test('С9. Закрытая неразобранная не разбирается', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId, companyId } = yield* createBoardWithVacancies([]);
        yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer'),
          greenhouseJob(2, 'Designer'),
        ]);

        const { sent } = yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer'),
        ]);
        const [open, gone] = yield* providerVacanciesOf(boardId);
        assert.ok(open !== undefined && gone !== undefined);
        let modelCalls = 0;
        const report = yield* parse(gone.id, () => {
          modelCalls += 1;
          return Effect.succeed(modelAnswer());
        });

        const [, row] = yield* providerVacanciesOf(boardId);
        assert.ok(row?.closedAt instanceof Date);
        assert.equal(row.status, 'pending');
        assert.equal(row.vacancyId, null);
        assert.deepEqual(
          sent.map((message) => message.providerVacancyId),
          [open.id],
        );
        assert.equal(report, 'skipped');
        assert.equal(modelCalls, 0);
        assert.deepEqual(yield* vacanciesOfCompany(companyId), []);
      }),
    );
  });
});
