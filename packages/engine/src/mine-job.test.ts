import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import type {
  Connector,
  MineError,
  MinePublication,
  MineResult,
} from '@job-market/connectors';
import { authors, Db, publications, sources } from '@job-market/db';
import type { NewPublicationRow, PublicationRow } from '@job-market/db';
import { eq, like, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import {
  failed,
  fakeConnector,
  memoryJobQueue,
  queryError,
  runDb,
  runWithTestEngine,
  succeeded,
} from './engine.test-utils.ts';
import type { MemoryJobQueue } from './engine.test-utils.ts';
import { EnqueueError } from './errors/index.ts';
import { handleMineJob } from './mine-job.ts';
import type { MineJob } from './queues.ts';

const PREFIX = 'test_engine_mine_';
const NOW = new Date('2026-11-20T12:00:00.000Z');
const MINUTE_MS = 60 * 1000;

let sourceId = '';
let created = 0;

async function addPublication(
  overrides: Partial<NewPublicationRow> = {},
): Promise<PublicationRow> {
  created += 1;
  const externalId = `${PREFIX}acme/${String(created)}`;
  const [row] = await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .insert(publications)
        .values({
          sourceId,
          connector: 'greenhouse',
          externalId,
          url: `https://job-boards.greenhouse.io/${externalId}`,
          content: `Product Manager в Acme, ${String(created)}`,
          postedAt: NOW,
          contentHash: `${PREFIX}${String(created)}`,
          ...overrides,
        })
        .returning();
    }),
  );
  assert.ok(row !== undefined);
  return row;
}

async function publicationRow(id: string): Promise<PublicationRow> {
  const [row] = await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .select()
        .from(publications)
        .where(eq(publications.id, id));
    }),
  );
  assert.ok(row !== undefined);
  return row;
}

function mining(
  result: (
    publication: MinePublication,
  ) => Effect.Effect<MineResult, MineError>,
) {
  return fakeConnector('greenhouse', { mine: result });
}

const mineFailure = queryError('insert into "vacancies"');

const run = (
  publication: Pick<PublicationRow, 'id'>,
  connector: Connector,
  mineQueue: MemoryJobQueue<MineJob> = memoryJobQueue<MineJob>(),
) =>
  runWithTestEngine(handleMineJob({ publicationId: publication.id }), {
    now: NOW,
    connectors: [connector],
    mineQueue,
  });

async function removeRows(): Promise<void> {
  await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      yield* db
        .delete(publications)
        .where(like(publications.externalId, `${PREFIX}%`));
      yield* db.delete(authors).where(like(authors.externalId, `${PREFIX}%`));
      yield* db.delete(sources).where(like(sources.key, `${PREFIX}%`));
    }),
  );
}

before(async () => {
  await removeRows();
  const [source] = await runDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .insert(sources)
        .values({
          connector: 'greenhouse',
          key: `${PREFIX}acme`,
          platform: 'geekjobs',
          name: PREFIX,
          nextRunAt: sql`'infinity'`,
        })
        .returning({ id: sources.id });
    }),
  );
  assert.ok(source !== undefined);
  sourceId = source.id;
});

after(removeRows);

describe('handleMineJob', () => {
  test('mines a pending publication, and a repeated delivery skips it', async () => {
    const publication = await addPublication();
    const fake = mining(() =>
      Effect.succeed({ status: 'vacancy', vacancies: 2 }),
    );

    const first = await succeeded(run(publication, fake.connector));
    const repeat = await succeeded(run(publication, fake.connector));

    assert.deepEqual(first, { status: 'vacancy', vacancies: 2 });
    assert.deepEqual(repeat, { status: 'skipped', vacancies: 0 });
    assert.equal(fake.mined.length, 1);
    const row = await publicationRow(publication.id);
    assert.equal(row.status, 'processing');
    assert.equal(row.attempts, 1);
    assert.deepEqual(row.claimedAt, NOW);
  });

  test('gives mine the claimed publication with its author or without one', async () => {
    const [author] = await runDb(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db
          .insert(authors)
          .values({
            connector: 'greenhouse',
            externalId: `${PREFIX}acme`,
            name: 'Acme',
            url: 'https://job-boards.greenhouse.io/acme',
          })
          .returning({ id: authors.id });
      }),
    );
    assert.ok(author !== undefined);
    const withAuthor = await addPublication({ authorId: author.id });
    const withoutAuthor = await addPublication();
    const fake = mining(() =>
      Effect.succeed({ status: 'not_vacancy', vacancies: 0 }),
    );

    await succeeded(run(withAuthor, fake.connector));
    await succeeded(run(withoutAuthor, fake.connector));

    assert.deepEqual(
      fake.mined.map(({ id, content, postedAt, author: from }) => ({
        id,
        content,
        postedAt,
        author: from,
      })),
      [
        {
          id: withAuthor.id,
          content: withAuthor.content,
          postedAt: NOW,
          author: {
            name: 'Acme',
            url: 'https://job-boards.greenhouse.io/acme',
            headline: null,
          },
        },
        {
          id: withoutAuthor.id,
          content: withoutAuthor.content,
          postedAt: NOW,
          author: null,
        },
      ],
    );
  });

  test('takes a processing publication only after the claim timed out', async () => {
    const fresh = await addPublication({
      status: 'processing',
      attempts: 1,
      claimedAt: new Date(NOW.getTime() - 5 * MINUTE_MS),
    });
    const stale = await addPublication({
      status: 'processing',
      attempts: 1,
      claimedAt: new Date(NOW.getTime() - 20 * MINUTE_MS),
    });
    const fake = mining(() =>
      Effect.succeed({ status: 'not_vacancy', vacancies: 0 }),
    );

    assert.deepEqual(await succeeded(run(fresh, fake.connector)), {
      status: 'skipped',
      vacancies: 0,
    });
    assert.deepEqual(await succeeded(run(stale, fake.connector)), {
      status: 'not_vacancy',
      vacancies: 0,
    });
    assert.equal(fake.mined.length, 1);
    assert.equal((await publicationRow(stale.id)).attempts, 2);
  });

  test('skips a publication of an unregistered connector and a missing one', async () => {
    const publication = await addPublication();
    const ashby = fakeConnector('ashby');

    assert.deepEqual(await succeeded(run(publication, ashby.connector)), {
      status: 'skipped',
      vacancies: 0,
    });
    assert.deepEqual(
      await succeeded(run({ id: crypto.randomUUID() }, ashby.connector)),
      { status: 'skipped', vacancies: 0 },
    );
    assert.deepEqual(await publicationRow(publication.id), publication);
  });

  test('marks a copy of a mined text as duplicate without calling mine', async () => {
    const original = await addPublication({ status: 'vacancy' });
    const copy = await addPublication({ contentHash: original.contentHash });
    const fake = fakeConnector('greenhouse');

    const result = await succeeded(run(copy, fake.connector));

    assert.deepEqual(result, { status: 'duplicate', vacancies: 0 });
    assert.equal(fake.mined.length, 0);
    const row = await publicationRow(copy.id);
    assert.equal(row.status, 'duplicate');
    assert.equal(row.duplicateOfId, original.id);
    assert.deepEqual(row.processedAt, NOW);
  });

  test('returns a failed attempt to pending and queues its retry', async () => {
    const publication = await addPublication();
    const fake = mining(() => Effect.fail(mineFailure));
    const queue = memoryJobQueue<MineJob>();

    const result = await succeeded(run(publication, fake.connector, queue));

    assert.deepEqual(result, { status: 'retrying', vacancies: 0 });
    const row = await publicationRow(publication.id);
    assert.equal(row.status, 'pending');
    assert.equal(row.lastError, `${mineFailure.message}: connection reset`);
    assert.deepEqual(queue.jobs, [
      {
        publicationId: publication.id,
        delaySeconds: 300,
        idempotencyKey: `${publication.id}:1`,
      },
    ]);
  });

  test('fails the publication on the third failed attempt', async () => {
    const publication = await addPublication({ attempts: 2 });
    const fake = mining(() => Effect.fail(mineFailure));
    const queue = memoryJobQueue<MineJob>();

    const result = await succeeded(run(publication, fake.connector, queue));

    assert.deepEqual(result, { status: 'failed', vacancies: 0 });
    const row = await publicationRow(publication.id);
    assert.equal(row.status, 'failed');
    assert.equal(row.attempts, 3);
    assert.deepEqual(row.processedAt, NOW);
    assert.deepEqual(queue.jobs, []);
  });

  test('fails when the retry is not sent, and the next delivery takes the publication', async () => {
    const publication = await addPublication();
    const fake = mining(() => Effect.fail(mineFailure));

    const error = await failed(
      run(
        publication,
        fake.connector,
        memoryJobQueue<MineJob>({ failOnBatch: 1 }),
      ),
    );

    assert.ok(error instanceof EnqueueError);
    const row = await publicationRow(publication.id);
    assert.equal(row.status, 'pending');
    assert.equal(row.attempts, 1);
    await succeeded(run(publication, fake.connector));
    assert.equal(fake.mined.length, 2);
    assert.equal((await publicationRow(publication.id)).attempts, 2);
  });

  test('a failure does not overwrite the outcome another handler already wrote', async () => {
    const publication = await addPublication();
    const fake = mining((claimed) =>
      Effect.promise(async () =>
        runDb(
          Effect.gen(function* () {
            const db = yield* Db;
            yield* db
              .update(publications)
              .set({ status: 'vacancy' })
              .where(eq(publications.id, claimed.id));
          }),
        ),
      ).pipe(Effect.andThen(Effect.fail(mineFailure))),
    );

    await succeeded(run(publication, fake.connector));

    assert.equal((await publicationRow(publication.id)).status, 'vacancy');
  });
});
