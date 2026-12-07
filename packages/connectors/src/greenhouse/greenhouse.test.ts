import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { authors, publications, sources, vacancies } from '@job-market/db';
import type { PublicationRow } from '@job-market/db';
import { asc, eq, like } from 'drizzle-orm';
import { Effect } from 'effect';

import type { Connector } from '../contract.ts';
import {
  addSource,
  extractedRole,
  fakeExtractor,
  minePublication,
  onTestDb,
  removeRows,
  sourceRow,
  succeeded,
} from '../fixtures.test-utils.ts';
import type { FakeExtractor } from '../fixtures.test-utils.ts';
import { InvalidSourceConfig } from '../invalid-source-config.ts';
import {
  fakeGreenhouseBoards,
  greenhouseJob,
  greenhouseOnTestDb,
} from './fake-greenhouse.test-utils.ts';
import type { FakeGreenhouseBoards } from './fake-greenhouse.test-utils.ts';
import { makeGreenhouse } from './greenhouse.ts';

const PREFIX = 'test_connectors_greenhouse_';
const BOARD = `${PREFIX}acme`;

let sourceId = '';

const job = (id: number, firstPublished: string) =>
  greenhouseJob({
    id,
    absoluteUrl: `https://job-boards.greenhouse.io/wrike/jobs/${String(id)}`,
    title: `Account Development Manager ${String(id)}`,
    firstPublished,
  });

type Connected = {
  readonly boards: FakeGreenhouseBoards;
  readonly extractor: FakeExtractor;
  readonly run: <A, E>(
    use: (greenhouse: Connector) => Effect.Effect<A, E>,
  ) => Promise<A>;
};

function connect(
  jobs: ReturnType<typeof job>[],
  options: { readonly failOnCall?: number } = {},
): Connected {
  const boards = fakeGreenhouseBoards(new Map([[BOARD, jobs]]), options);
  const extractor = fakeExtractor([
    extractedRole({ title: 'Account Development Manager' }),
  ]);
  const layer = greenhouseOnTestDb(boards, extractor.layer);
  return {
    boards,
    extractor,
    run: async (use) =>
      succeeded(
        makeGreenhouse.pipe(Effect.flatMap(use), Effect.provide(layer)),
      ),
  };
}

async function drain(connected: Connected) {
  const source = await sourceRow(sourceId);
  return connected.run((greenhouse) =>
    greenhouse.drain(source, { deadline: Number.MAX_SAFE_INTEGER }),
  );
}

async function boardPublications(): Promise<PublicationRow[]> {
  return onTestDb((db) =>
    db
      .select()
      .from(publications)
      .where(like(publications.externalId, `${BOARD}/%`))
      .orderBy(asc(publications.externalId)),
  );
}

async function drainedPublication(connected: Connected) {
  await drain(connected);
  const [row] = await boardPublications();
  assert.ok(row !== undefined);
  return minePublication(row);
}

async function clean(): Promise<void> {
  await removeRows(PREFIX);
  await onTestDb((db) =>
    db.delete(authors).where(like(authors.externalId, `${PREFIX}%`)),
  );
}

before(async () => {
  await clean();
});

beforeEach(async () => {
  await clean();
  sourceId = await addSource(PREFIX);
});

after(async () => {
  await clean();
});

describe('Greenhouse connector', () => {
  test('writes the new jobs of a board once, with the company as the author', async () => {
    const jobs = [
      job(1, '2025-03-01T10:00:00-05:00'),
      job(2, '2026-11-24T10:00:00Z'),
    ];

    const first = await drain(connect(jobs));

    assert.equal(first.status, 'done');
    assert.equal(first.inserted, 2);
    const rows = await boardPublications();
    const [author] = await onTestDb((db) =>
      db.select().from(authors).where(eq(authors.externalId, BOARD)),
    );
    assert.equal(author?.name, 'Wrike');
    assert.ok(rows.every((row) => row.authorId === author.id));
    assert.deepEqual((await sourceRow(sourceId)).cursor, {
      publishedAfter: '2026-11-24T10:00:00.000Z',
    });

    const again = await drain(connect(jobs));
    assert.equal(again.inserted, 0);

    const next = await drain(
      connect([...jobs, job(3, '2026-11-25T09:00:00Z')]),
    );
    assert.equal(next.inserted, 1);
    assert.equal((await boardPublications()).length, 3);
  });

  test('a board that does not answer fails the poll and keeps the cursor and publications', async () => {
    const jobs = [job(1, '2026-11-24T10:00:00Z')];
    await drain(connect(jobs));
    const { cursor } = await sourceRow(sourceId);

    const failed = await drain(connect(jobs, { failOnCall: 1 }));

    assert.equal(failed.status, 'failed');
    assert.equal(failed.inserted, 0);
    assert.deepEqual(failed.cursor, cursor);
    assert.deepEqual((await sourceRow(sourceId)).cursor, cursor);
    assert.equal((await boardPublications()).length, 1);
  });

  test('a config with an unknown field fails the poll without reading the board', async () => {
    await onTestDb((db) =>
      db
        .update(sources)
        .set({ config: { board: 'acme', token: 'x' } })
        .where(eq(sources.id, sourceId)),
    );
    const connected = connect([job(1, '2026-11-24T10:00:00Z')]);

    const failed = await drain(connected);

    assert.ok(failed.status === 'failed');
    assert.ok(failed.error instanceof InvalidSourceConfig);
    assert.deepEqual(connected.boards.boards, []);
  });

  test('mines a job with the extractor only', async () => {
    const connected = connect([job(1, '2026-11-24T10:00:00Z')]);
    const publication = await drainedPublication(connected);

    const result = await connected.run((greenhouse) =>
      greenhouse.mine(publication),
    );

    assert.deepEqual(result, { status: 'vacancy', vacancies: 1 });
    assert.equal(connected.extractor.calls.length, 1);
    const saved = await onTestDb((db) =>
      db
        .select({ title: vacancies.title })
        .from(vacancies)
        .where(eq(vacancies.publicationId, publication.id)),
    );
    assert.deepEqual(
      saved.map((vacancy) => vacancy.title),
      ['Account Development Manager'],
    );
  });

  test('an empty job is not_vacancy without calling the extractor', async () => {
    const connected = connect([job(1, '2026-11-24T10:00:00Z')]);
    const publication = await drainedPublication(connected);

    const result = await connected.run((greenhouse) =>
      greenhouse.mine({ ...publication, content: '🙂' }),
    );

    assert.deepEqual(result, { status: 'not_vacancy', vacancies: 0 });
    assert.equal(connected.extractor.calls.length, 0);
  });
});
