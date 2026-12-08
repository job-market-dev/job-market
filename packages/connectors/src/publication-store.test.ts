import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import {
  authors,
  Db,
  publicationLinks,
  publications,
  sources,
} from '@job-market/db';
import type { PublicationRow } from '@job-market/db';
import { asc, eq, like } from 'drizzle-orm';
import { Effect, Exit } from 'effect';
import { TestClock } from 'effect/testing';

import { contentHash } from './content-hash.ts';
import type { ParsedPublication, PublicationLink } from './contract.ts';
import {
  addSource,
  publicationRow,
  removeRows,
  onTestDb,
  sourceRow,
} from './fixtures.test-utils.ts';
import { PublicationStore } from './publication-store.ts';
import type { PublicationsToStore } from './publication-store.ts';

const PREFIX = 'test_connectors_save_publications_';
const AUTHOR = `${PREFIX}acme`;
const NOW = new Date('2026-11-20T12:00:00.000Z');

let sourceId = '';

function externalId(number: number): string {
  return `${PREFIX}acme/${String(number)}`;
}

function publication(
  number: number,
  overrides: Partial<ParsedPublication> = {},
): ParsedPublication {
  return {
    externalId: externalId(number),
    url: `https://job-boards.greenhouse.io/acme/jobs/${String(number)}`,
    content: `Product Manager ${String(number)}`,
    publishedAt: new Date('2026-11-19T09:00:00.000Z'),
    author: {
      externalId: AUTHOR,
      name: 'Acme',
      url: 'https://job-boards.greenhouse.io/acme',
      headline: null,
    },
    ...overrides,
  };
}

function withLinks(
  number: number,
  links: readonly PublicationLink[],
): ParsedPublication {
  const parsed = publication(number);
  return {
    ...parsed,
    linked: { content: `${parsed.content}\n\n## Linked`, links },
  };
}

function save(batch: Partial<PublicationsToStore>) {
  return Effect.runPromiseExit(
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW.getTime());
      const store = yield* PublicationStore;
      return yield* store.save({
        connector: 'greenhouse',
        sourceId,
        cursor: null,
        publications: [],
        ...batch,
      });
    }).pipe(
      Effect.provide(PublicationStore.layer),
      Effect.provide(TestClock.layer()),
      Effect.provide(Db.layer),
    ),
  );
}

async function saved(
  batch: Partial<PublicationsToStore>,
): Promise<readonly string[]> {
  const exit = await save(batch);
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

async function writtenAuthors() {
  return onTestDb((db) =>
    db
      .select()
      .from(authors)
      .where(like(authors.externalId, `${PREFIX}%`)),
  );
}

async function writtenPublications(): Promise<PublicationRow[]> {
  return onTestDb((db) =>
    db
      .select()
      .from(publications)
      .where(like(publications.externalId, `${PREFIX}%`))
      .orderBy(asc(publications.externalId)),
  );
}

async function linksOf(number: number) {
  return onTestDb((db) =>
    db
      .select({
        position: publicationLinks.position,
        url: publicationLinks.url,
        host: publicationLinks.host,
        status: publicationLinks.status,
      })
      .from(publicationLinks)
      .innerJoin(
        publications,
        eq(publications.id, publicationLinks.publicationId),
      )
      .where(eq(publications.externalId, externalId(number)))
      .orderBy(asc(publicationLinks.position)),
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
  sourceId = await addSource(PREFIX);
});

after(async () => {
  await clean();
});

const read: PublicationLink = {
  url: 'https://www.linkedin.com/jobs/view/1',
  targetUrl: null,
  status: 'read',
  reader: 'linkedin-job',
  error: null,
};

const short: PublicationLink = {
  url: 'https://lnkd.in/abc',
  targetUrl: 'https://www.LinkedIn.com/posts/x',
  status: 'no_data',
  reader: 'linkedin-post',
  error: null,
};

describe('PublicationStore', () => {
  test('writes new publications pending with their author and the cursor of the source', async () => {
    const ids = await saved({
      cursor: { publishedAfter: '2026-11-19T09:00:00.000Z' },
      publications: [publication(1), publication(2)],
    });

    assert.equal(ids.length, 2);
    const rows = await Promise.all(ids.map(async (id) => publicationRow(id)));
    const [author, ...others] = await writtenAuthors();
    assert.ok(author !== undefined);
    assert.deepEqual(others, []);
    for (const row of rows) {
      assert.equal(row.status, 'pending');
      assert.equal(row.sourceId, sourceId);
      assert.equal(row.connector, 'greenhouse');
      assert.equal(row.authorId, author.id);
    }
    assert.deepEqual((await sourceRow(sourceId)).cursor, {
      publishedAfter: '2026-11-19T09:00:00.000Z',
    });
  });

  test('stores the linked text with its links and hashes the text without them', async () => {
    const [id] = await saved({
      publications: [
        publication(1, {
          content: 'Apply: https://lnkd.in/abc',
          linked: {
            content: 'Apply: https://lnkd.in/abc\n\n## Linked job\nDetails',
            links: [short],
          },
        }),
      ],
    });
    assert.ok(id !== undefined);

    const row = await publicationRow(id);
    assert.equal(
      row.content,
      'Apply: https://lnkd.in/abc\n\n## Linked job\nDetails',
    );
    assert.equal(row.contentHash, contentHash('Apply: https://lnkd.in/abc'));
  });

  test('numbers the links in order and takes the host from the target url, lower-cased', async () => {
    const broken: PublicationLink = {
      url: 'not a url',
      targetUrl: null,
      status: 'unsupported',
      reader: null,
      error: null,
    };

    await saved({ publications: [withLinks(1, [read, short, broken])] });

    assert.deepEqual(await linksOf(1), [
      { position: 0, url: read.url, host: 'www.linkedin.com', status: 'read' },
      {
        position: 1,
        url: short.url,
        host: 'www.linkedin.com',
        status: 'no_data',
      },
      { position: 2, url: broken.url, host: '', status: 'unsupported' },
    ]);
  });

  test('dates a publication without a date by the clock', async () => {
    const [id] = await saved({
      publications: [publication(1, { publishedAt: null, author: null })],
    });
    assert.ok(id !== undefined);

    const row = await publicationRow(id);
    assert.deepEqual(row.postedAt, NOW);
    assert.equal(row.authorId, null);
  });

  test('returns only publications written for the first time and leaves the written ones and their links as they were', async () => {
    await saved({ publications: [withLinks(1, [read, short])] });

    const ids = await saved({
      publications: [
        withLinks(1, [read]),
        publication(1, { content: 'Changed' }),
        publication(2),
      ],
    });

    assert.equal(ids.length, 1);
    assert.deepEqual(
      (await writtenPublications()).map((row) => row.content),
      ['Product Manager 1\n\n## Linked', 'Product Manager 2'],
    );
    assert.equal((await linksOf(1)).length, 2);
    assert.deepEqual(await saved({ publications: [publication(2)] }), []);
  });

  test('writes a publication repeated in the batch once, as it came first, with its links', async () => {
    const ids = await saved({
      publications: [withLinks(1, [read, short]), withLinks(1, [read])],
    });

    assert.equal(ids.length, 1);
    assert.equal((await writtenPublications()).length, 1);
    assert.deepEqual(
      (await linksOf(1)).map((link) => link.url),
      [read.url, short.url],
    );
  });

  test('skips a publication that failed to be mined and does not write its links', async () => {
    await onTestDb((db) =>
      db.insert(publications).values({
        sourceId,
        connector: 'greenhouse',
        externalId: externalId(1),
        url: 'https://job-boards.greenhouse.io/acme/jobs/1',
        content: 'Old text',
        contentHash: `${PREFIX}old`,
        postedAt: NOW,
        status: 'failed',
        attempts: 1,
        lastError: 'model timeout',
      }),
    );

    const ids = await saved({ publications: [withLinks(1, [read])] });

    assert.deepEqual(ids, []);
    const [row] = await writtenPublications();
    assert.equal(row?.status, 'failed');
    assert.equal(row.attempts, 1);
    assert.equal(row.lastError, 'model timeout');
    assert.equal(row.content, 'Old text');
    assert.deepEqual(await linksOf(1), []);
  });

  test('writes one author for several posts and overwrites its name, url and headline keeping the id', async () => {
    await saved({ publications: [publication(1), publication(2)] });
    const [first] = await writtenAuthors();
    assert.ok(first !== undefined);

    await saved({
      publications: [
        publication(3, {
          author: {
            externalId: AUTHOR,
            name: 'Acme Inc',
            url: 'https://acme.example',
            headline: 'Hiring',
          },
        }),
      ],
    });

    const [author, ...others] = await writtenAuthors();
    assert.deepEqual(others, []);
    assert.equal(author?.id, first.id);
    assert.deepEqual(
      [author.name, author.url, author.headline],
      ['Acme Inc', 'https://acme.example', 'Hiring'],
    );
    assert.deepEqual(author.updatedAt, NOW);
  });

  test('changes only the cursor of the source', async () => {
    const nextRunAt = new Date('2026-11-21T00:00:00.000Z');
    await onTestDb((db) =>
      db
        .update(sources)
        .set({ consecutiveFailures: 2, nextRunAt, lastError: 'HTTP 503' })
        .where(eq(sources.id, sourceId)),
    );

    await saved({ cursor: { cursorId: 10 } });

    const source = await onTestDb((db) =>
      db.select().from(sources).where(eq(sources.id, sourceId)),
    );
    assert.deepEqual(
      source.map((row) => [
        row.cursor,
        row.consecutiveFailures,
        row.nextRunAt,
        row.lastError,
      ]),
      [[{ cursorId: 10 }, 2, nextRunAt, 'HTTP 503']],
    );
  });

  test('does not write a publication without letters but writes the cursor and a bare link', async () => {
    const ids = await saved({
      cursor: { cursorId: 12 },
      publications: [
        publication(1, { content: '🔥🔥🔥 👇 2026' }),
        publication(2, { content: 'https://lnkd.in/abc' }),
      ],
    });

    const rows = await writtenPublications();
    assert.deepEqual(
      rows.map((row) => row.externalId),
      [externalId(2)],
    );
    assert.deepEqual(
      ids,
      rows.map((row) => row.id),
    );
    assert.deepEqual((await sourceRow(sourceId)).cursor, { cursorId: 12 });
  });

  test('writes nothing when the batch cannot be written', async () => {
    const exit = await save({
      sourceId: crypto.randomUUID(),
      publications: [publication(1)],
    });

    assert.ok(Exit.isFailure(exit));
    assert.deepEqual(await writtenAuthors(), []);
  });
});
