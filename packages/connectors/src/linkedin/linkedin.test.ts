import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { ActorRunError, ApifyRequestError } from '@job-market/apify';
import type { Classification } from '@job-market/classifier';
import { authors, publicationLinks, publications } from '@job-market/db';
import { asc, eq, like } from 'drizzle-orm';
import { Effect } from 'effect';

import {
  addSource,
  extractedRole,
  fakeClassifier,
  fakeExtractor,
  minePublication,
  onTestDb,
  removeRows,
  sourceRow,
  succeeded,
} from '../fixtures.test-utils.ts';
import {
  fakeLinkedinSearch,
  linkedinOnTestDb,
  linkedinPost,
} from './fake-linkedin.test-utils.ts';
import type { Collected } from './fake-linkedin.test-utils.ts';
import { makeLinkedin } from './linkedin.ts';

const PREFIX = 'test_connectors_linkedin_';
const NOW = new Date();
const CONFIG = { queries: ['hiring react developer'], maxPosts: 50 };

let sourceId = '';

const post = (id: number, content = `Hiring #${String(id)}`) =>
  linkedinPost(id, NOW, {
    id: `${PREFIX}${String(id)}`,
    content,
    author: {
      name: 'Jane Doe',
      url: `https://www.linkedin.com/in/${PREFIX}jane`,
      headline: 'Hiring at Acme',
      publicIdentifier: `${PREFIX}jane`,
    },
  });

function connect(
  collected: Collected,
  options: {
    readonly classification?: Classification;
    readonly startFails?: ApifyRequestError;
    readonly collectFails?: ActorRunError;
  } = {},
) {
  const search = fakeLinkedinSearch(collected, {
    startFails: options.startFails,
    collectFails: options.collectFails,
  });
  const classifier = fakeClassifier(
    options.classification ?? { kind: 'vacancy' },
  );
  const extractor = fakeExtractor([
    extractedRole({ title: 'Frontend Developer' }),
  ]);
  const layer = linkedinOnTestDb(search, {
    classifier: classifier.layer,
    extractor: extractor.layer,
    enrich: (text) =>
      text.includes('lnkd.in')
        ? {
            text: `${text}\n\n--- Вакансия по ссылке https://lnkd.in/abc\nДетали`,
            links: [
              {
                url: 'https://lnkd.in/abc',
                target: 'https://www.linkedin.com/jobs/view/1',
                status: 'read',
                reader: 'linkedin-job',
                error: null,
              },
            ],
          }
        : { text, links: [] },
  });
  const run = async <A, E>(
    use: (linkedin: Effect.Success<typeof makeLinkedin>) => Effect.Effect<A, E>,
  ): Promise<A> =>
    succeeded(makeLinkedin.pipe(Effect.flatMap(use), Effect.provide(layer)));
  return { search, classifier, extractor, run };
}

type Connected = ReturnType<typeof connect>;

async function drain(connected: Connected) {
  const source = await sourceRow(sourceId);
  return connected.run((linkedin) =>
    linkedin.drain(source, { deadline: Number.MAX_SAFE_INTEGER }),
  );
}

async function searchPublications() {
  return onTestDb((db) =>
    db
      .select()
      .from(publications)
      .where(like(publications.externalId, `${PREFIX}%`))
      .orderBy(asc(publications.externalId)),
  );
}

async function clean(): Promise<void> {
  await removeRows(PREFIX);
  await onTestDb((db) =>
    db.delete(authors).where(like(authors.externalId, `in/${PREFIX}%`)),
  );
}

before(async () => {
  await clean();
});

beforeEach(async () => {
  await clean();
  sourceId = await addSource(PREFIX, { connector: 'linkedin', config: CONFIG });
});

after(async () => {
  await clean();
});

describe('Linkedin connector', () => {
  test('writes the posts of a finished search with their authors', async () => {
    const result = await drain(connect([post(1), post(2)]));

    assert.equal(result.status, 'done');
    assert.equal(result.inserted, 2);
    assert.equal(result.cursor, null);
    const rows = await searchPublications();
    assert.deepEqual(
      rows.map((row) => row.content),
      ['Hiring #1', 'Hiring #2'],
    );
    const written = await onTestDb((db) =>
      db
        .select()
        .from(authors)
        .where(like(authors.externalId, `in/${PREFIX}%`)),
    );
    assert.deepEqual(
      written.map((author) => author.externalId),
      [`in/${PREFIX}jane`],
    );
  });

  test('reads the links of the posts before writing them', async () => {
    await drain(connect([post(1, 'Откликайтесь: https://lnkd.in/abc')]));

    const [row] = await searchPublications();
    assert.match(row?.content ?? '', /--- Вакансия по ссылке/u);
    const links = await onTestDb((db) =>
      db
        .select()
        .from(publicationLinks)
        .where(eq(publicationLinks.publicationId, row?.id ?? '')),
    );
    assert.deepEqual(
      links.map((link) => [link.url, link.status]),
      [['https://lnkd.in/abc', 'read']],
    );
  });

  test('a search still running keeps its run id for the next poll', async () => {
    const result = await drain(connect('running'));

    assert.equal(result.status, 'more');
    assert.deepEqual(result.cursor, { runId: 'run-1' });
    assert.deepEqual((await sourceRow(sourceId)).cursor, { runId: 'run-1' });
  });

  test('the next poll waits for the running search and a failed run drops its id', async () => {
    await drain(connect('running'));
    const failing = connect([], {
      collectFails: new ActorRunError({ runId: 'run-1', status: 'FAILED' }),
    });

    const result = await drain(failing);

    assert.equal(failing.search.started.length, 0);
    assert.deepEqual(
      failing.search.collected.map((run) => run.runId),
      ['run-1'],
    );
    assert.equal(result.status, 'failed');
    assert.equal(result.cursor, null);
    assert.equal((await sourceRow(sourceId)).cursor, null);
  });

  test('a search that does not start fails the poll and writes nothing', async () => {
    const result = await drain(
      connect([post(1)], {
        startFails: new ApifyRequestError({
          actorId: 'harvestapi~linkedin-post-search',
          statusCode: 402,
          cause: new Error('402'),
        }),
      }),
    );

    assert.equal(result.status, 'failed');
    assert.equal(result.inserted, 0);
    assert.equal((await searchPublications()).length, 0);
  });

  test('mines a post with the classifier and then the extractor', async () => {
    const connected = connect([post(1)]);
    await drain(connected);
    const [row] = await searchPublications();
    assert.ok(row !== undefined);

    const result = await connected.run((linkedin) =>
      linkedin.mine(minePublication(row)),
    );

    assert.deepEqual(result, { status: 'vacancy', vacancies: 1 });
    assert.equal(connected.classifier.calls.length, 1);
    assert.equal(connected.extractor.calls.length, 1);
  });

  test('a post the classifier rejects is not_vacancy without the extractor', async () => {
    const connected = connect([post(1)], {
      classification: { kind: 'not_vacancy', reason: 'trash', note: 'Резюме' },
    });
    await drain(connected);
    const [row] = await searchPublications();
    assert.ok(row !== undefined);

    const result = await connected.run((linkedin) =>
      linkedin.mine(minePublication(row)),
    );

    assert.deepEqual(result, { status: 'not_vacancy', vacancies: 0 });
    assert.equal(connected.extractor.calls.length, 0);
  });
});
