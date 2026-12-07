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
import type { AshbyJob } from './ashby-boards.ts';
import { makeAshby } from './ashby.ts';
import {
  ashbyJob,
  ashbyOnTestDb,
  fakeAshbyBoards,
} from './fake-ashby.test-utils.ts';
import type { FakeAshbyBoards } from './fake-ashby.test-utils.ts';

const PREFIX = 'test_connectors_ashby_';
const BOARD = `${PREFIX}acme`;

let sourceId = '';

const job = (id: number, publishedAt: string): AshbyJob =>
  ashbyJob({
    id: String(id),
    jobUrl: `https://jobs.ashbyhq.com/Perplexity/${String(id)}`,
    publishedAt,
  });

type Connected = {
  readonly boards: FakeAshbyBoards;
  readonly extractor: FakeExtractor;
  readonly run: <A, E>(
    use: (ashby: Connector) => Effect.Effect<A, E>,
  ) => Promise<A>;
};

function connect(
  jobs: readonly AshbyJob[],
  options: { readonly failOnCall?: number } = {},
): Connected {
  const boards = fakeAshbyBoards(new Map([[BOARD, jobs]]), options);
  const extractor = fakeExtractor([
    extractedRole({ title: 'Product Marketing Manager' }),
  ]);
  const layer = ashbyOnTestDb(boards, extractor.layer);
  return {
    boards,
    extractor,
    run: async (use) =>
      succeeded(makeAshby.pipe(Effect.flatMap(use), Effect.provide(layer))),
  };
}

async function drain(connected: Connected) {
  const source = await sourceRow(sourceId);
  return connected.run((ashby) =>
    ashby.drain(source, { deadline: Number.MAX_SAFE_INTEGER }),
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

async function setConfig(config: Readonly<Record<string, unknown>>) {
  await onTestDb((db) =>
    db.update(sources).set({ config }).where(eq(sources.id, sourceId)),
  );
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
  sourceId = await addSource(PREFIX, {
    connector: 'ashby',
    config: { company: 'Perplexity' },
  });
});

after(async () => {
  await clean();
});

describe('Ashby connector', () => {
  test('writes the new jobs of a board once, with the company from the config as the author', async () => {
    const jobs = [
      job(1, '2025-03-01T10:00:00.000+00:00'),
      job(2, '2026-11-24T10:00:00.123+00:00'),
    ];

    const first = await drain(connect(jobs));

    assert.equal(first.status, 'done');
    assert.equal(first.inserted, 2);
    const rows = await boardPublications();
    assert.ok(rows.every((row) => row.connector === 'ashby'));
    const [author] = await onTestDb((db) =>
      db.select().from(authors).where(eq(authors.externalId, BOARD)),
    );
    assert.equal(author?.name, 'Perplexity');
    assert.ok(rows.every((row) => row.authorId === author.id));
    assert.deepEqual((await sourceRow(sourceId)).cursor, {
      publishedAfter: '2026-11-24T10:00:00.123Z',
    });

    const again = await drain(connect(jobs));
    assert.equal(again.inserted, 0);

    const next = await drain(
      connect([...jobs, job(3, '2026-11-25T09:00:00.000+00:00')]),
    );
    assert.equal(next.inserted, 1);
  });

  test('takes the company name without the spaces around it', async () => {
    await setConfig({ company: '  Perplexity AI  ' });

    await drain(connect([job(1, '2026-11-24T10:00:00.000+00:00')]));

    const [author] = await onTestDb((db) =>
      db.select().from(authors).where(eq(authors.externalId, BOARD)),
    );
    assert.equal(author?.name, 'Perplexity AI');
  });

  test('a source without a company fails the poll without reading the board', async () => {
    for (const config of [{}, { company: '   ' }]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- каждый config — свой опрос
      await setConfig(config);
      const connected = connect([job(1, '2026-11-24T10:00:00.000+00:00')]);

      // oxlint-disable-next-line eslint/no-await-in-loop -- каждый config — свой опрос
      const result = await drain(connected);

      assert.equal(result.status, 'failed');
      assert.deepEqual(connected.boards.boards, []);
    }
  });

  test('a board that does not answer fails the poll and keeps the cursor and publications', async () => {
    const jobs = [job(1, '2026-11-24T10:00:00.000+00:00')];
    await drain(connect(jobs));
    const { cursor } = await sourceRow(sourceId);

    const failed = await drain(connect(jobs, { failOnCall: 1 }));

    assert.equal(failed.status, 'failed');
    assert.equal(failed.inserted, 0);
    assert.deepEqual((await sourceRow(sourceId)).cursor, cursor);
    assert.equal((await boardPublications()).length, 1);
  });

  test('mines a job with the extractor only', async () => {
    const connected = connect([job(1, '2026-11-24T10:00:00.000+00:00')]);
    await drain(connected);
    const [row] = await boardPublications();
    assert.ok(row !== undefined);

    const result = await connected.run((ashby) =>
      ashby.mine(minePublication(row)),
    );

    assert.deepEqual(result, { status: 'vacancy', vacancies: 1 });
    assert.equal(connected.extractor.calls.length, 1);
    const saved = await onTestDb((db) =>
      db
        .select({ title: vacancies.title })
        .from(vacancies)
        .where(eq(vacancies.publicationId, row.id)),
    );
    assert.deepEqual(
      saved.map((vacancy) => vacancy.title),
      ['Product Marketing Manager'],
    );
  });
});
