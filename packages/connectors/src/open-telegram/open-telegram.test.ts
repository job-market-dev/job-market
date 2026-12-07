import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import type { Classification } from '@job-market/classifier';
import { authors, publicationLinks, publications } from '@job-market/db';
import type { PublicationRow } from '@job-market/db';
import { asc, eq, like } from 'drizzle-orm';
import { Effect } from 'effect';

import type { Connector } from '../contract.ts';
import {
  addSource,
  extractedRole,
  fakeClassifier,
  fakeEnricher,
  fakeExtractor,
  minePublication,
  onTestDb,
  removeRows,
  sourceRow,
  succeeded,
} from '../fixtures.test-utils.ts';
import {
  fakeTelegramPages,
  openTelegramOnTestDb,
  telegramMessage,
} from './fake-telegram.test-utils.ts';
import type { FakeTelegramOptions } from './fake-telegram.test-utils.ts';
import { makeOpenTelegram } from './open-telegram.ts';

const PREFIX = 'test_connectors_open_telegram_';
const CHANNEL = `${PREFIX}acme`;
const NOW = new Date();

let sourceId = '';

const message = (id: number, content?: string) =>
  telegramMessage(CHANNEL, id, {
    now: NOW,
    daysAgo: 1,
    ...(content === undefined ? {} : { content }),
  });

function connect(
  messages: ReturnType<typeof message>[],
  options: FakeTelegramOptions & {
    readonly classification?: Classification;
  } = {},
) {
  const pages = fakeTelegramPages(new Map([[CHANNEL, messages]]), options);
  const classifier = fakeClassifier(
    options.classification ?? { kind: 'vacancy' },
  );
  const extractor = fakeExtractor([
    extractedRole({ title: 'Product Manager' }),
  ]);
  const layer = openTelegramOnTestDb(pages, {
    classifier: classifier.layer,
    extractor: extractor.layer,
    enricher: fakeEnricher((text) =>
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
    ),
  });
  const run = async <A, E>(
    use: (telegram: Connector) => Effect.Effect<A, E>,
  ): Promise<A> =>
    succeeded(
      makeOpenTelegram.pipe(Effect.flatMap(use), Effect.provide(layer)),
    );
  return { pages, classifier, extractor, run };
}

type Connected = ReturnType<typeof connect>;

async function drain(connected: Connected) {
  const source = await sourceRow(sourceId);
  return connected.run((telegram) =>
    telegram.drain(source, { deadline: Number.MAX_SAFE_INTEGER }),
  );
}

async function channelPublications(): Promise<PublicationRow[]> {
  return onTestDb((db) =>
    db
      .select()
      .from(publications)
      .where(like(publications.externalId, `${CHANNEL}/%`))
      .orderBy(asc(publications.externalId)),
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
  sourceId = await addSource(PREFIX, { connector: 'open-telegram' });
});

after(async () => {
  await clean();
});

describe('OpenTelegram connector', () => {
  test('writes the messages of a channel with the linked sections and their links', async () => {
    const result = await drain(
      connect([message(1), message(2, 'Откликайтесь: https://lnkd.in/abc')]),
    );

    assert.equal(result.status, 'done');
    assert.equal(result.inserted, 2);
    assert.deepEqual(result.cursor, { cursorId: 2 });
    const [plain, linked] = await channelPublications();
    assert.equal(plain?.content, 'Вакансия 1');
    assert.match(linked?.content ?? '', /--- Вакансия по ссылке/u);
    const links = await onTestDb((db) =>
      db
        .select()
        .from(publicationLinks)
        .where(eq(publicationLinks.publicationId, linked?.id ?? '')),
    );
    assert.deepEqual(
      links.map((link) => [link.url, link.status]),
      [['https://lnkd.in/abc', 'read']],
    );
  });

  test('a page that fails after the first one writes what was read and fails the poll', async () => {
    const messages = Array.from({ length: 5 }, (_, index) =>
      message(index + 1),
    );

    const result = await drain(
      connect(messages, { pageSize: 3, failOnCall: 2 }),
    );

    assert.equal(result.status, 'failed');
    assert.equal(result.inserted, 3);
    assert.deepEqual(result.cursor, { passTopId: 5, resumeBeforeId: 3 });
    assert.deepEqual((await sourceRow(sourceId)).cursor, result.cursor);
  });

  test('a first page that fails writes nothing and keeps the cursor', async () => {
    const result = await drain(connect([message(1)], { failOnCall: 1 }));

    assert.equal(result.status, 'failed');
    assert.equal(result.inserted, 0);
    assert.equal((await channelPublications()).length, 0);
  });

  test('mines a vacancy with the classifier and then the extractor', async () => {
    const connected = connect([message(1)]);
    await drain(connected);
    const [row] = await channelPublications();
    assert.ok(row !== undefined);

    const result = await connected.run((telegram) =>
      telegram.mine(minePublication(row)),
    );

    assert.deepEqual(result, { status: 'vacancy', vacancies: 1 });
    assert.equal(connected.classifier.calls.length, 1);
    assert.equal(connected.extractor.calls.length, 1);
  });

  test('a post the classifier rejects is not_vacancy without the extractor', async () => {
    const connected = connect([message(1)], {
      classification: {
        kind: 'not_vacancy',
        reason: 'trash',
        note: 'Реклама курса',
      },
    });
    await drain(connected);
    const [row] = await channelPublications();
    assert.ok(row !== undefined);

    const result = await connected.run((telegram) =>
      telegram.mine(minePublication(row)),
    );

    assert.deepEqual(result, { status: 'not_vacancy', vacancies: 0 });
    assert.equal(connected.extractor.calls.length, 0);
  });
});
