import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Duration } from 'effect';
import { TestClock } from 'effect/testing';

import { drainedAt } from '../connector.test-utils.ts';
import { DEPTH_DAYS } from '../contract.ts';
import type { SourceRead } from '../contract.ts';
import {
  fakeTelegramPages,
  openTelegramReading,
  telegramMessage,
} from './fake-telegram.test-utils.ts';
import type { FakeTelegramPages } from './fake-telegram.test-utils.ts';
import { OpenTelegram } from './open-telegram.ts';
import type { TelegramMessage } from './parse-page.ts';
import type { TelegramCursor } from './read-channel.ts';

const NOW = new Date('2026-11-20T12:00:00.000Z');
const CHANNEL = 'forhr';

function message(
  id: number,
  daysAgo: number,
  content?: string,
): TelegramMessage {
  return telegramMessage(CHANNEL, id, {
    now: NOW,
    daysAgo,
    ...(content === undefined ? {} : { content }),
  });
}

const history = (
  length: number,
  daysAgo: (index: number) => number,
): TelegramMessage[] =>
  Array.from({ length }, (_, index) => message(index + 1, daysAgo(index)));

async function drain(
  pages: FakeTelegramPages,
  cursor: unknown,
  options: {
    readonly deadlineIn?: number;
    readonly config?: unknown;
  } = {},
) {
  return drainedAt(
    OpenTelegram,
    openTelegramReading(pages),
    {
      connector: 'open-telegram',
      key: CHANNEL,
      config: options.config ?? {},
      cursor,
    },
    {
      now: NOW,
      ...(options.deadlineIn === undefined
        ? {}
        : { deadline: NOW.getTime() + options.deadlineIn }),
    },
  );
}

async function readOk(
  pages: FakeTelegramPages,
  cursor: TelegramCursor | null,
  options: { readonly deadlineIn?: number } = {},
): Promise<SourceRead> {
  const { result, batch } = await drain(pages, cursor, options);
  assert.ok(batch !== undefined, 'nothing is written');
  return {
    publications: batch.publications,
    cursor: result.cursor,
    more: result.status === 'more',
    ...(result.status === 'failed' ? { error: result.error } : {}),
  };
}

const ids = (result: SourceRead): string[] =>
  result.publications
    .map((publication) => publication.externalId)
    .toSorted((a, b) => Number(a.split('/')[1]) - Number(b.split('/')[1]));

const idsOf = (...numbers: readonly number[]): string[] =>
  numbers.map((id) => `${CHANNEL}/${String(id)}`);

describe('OpenTelegram reading', () => {
  test('first pass takes everything within the depth, the next one only what is newer', async () => {
    const messages = history(10, (index) => (10 - index) / 2);
    const pages = fakeTelegramPages(new Map([[CHANNEL, messages]]));

    const first = await readOk(pages, null);

    assert.equal(first.publications.length, 10);
    assert.deepEqual(first.cursor, { cursorId: 10 });
    assert.equal(first.more, false);
    assert.equal(first.error, undefined);

    messages.push(message(11, 0), message(12, 0));
    const second = await readOk(pages, first.cursor);

    assert.deepEqual(ids(second), idsOf(11, 12));
    assert.deepEqual(second.cursor, { cursorId: 12 });
  });

  test('stops at the depth boundary and takes a message right on it', async () => {
    const messages = history(10, (index) => DEPTH_DAYS + 2 - index);

    const result = await readOk(
      fakeTelegramPages(new Map([[CHANNEL, messages]])),
      null,
    );

    assert.deepEqual(ids(result), idsOf(3, 4, 5, 6, 7, 8, 9, 10));
    assert.deepEqual(result.cursor, { cursorId: 10 });
  });

  test('a failed page keeps what was read and the next pass resumes without a gap', async () => {
    const messages = new Map([
      [CHANNEL, history(12, (index) => (12 - index) / 2)],
    ]);

    const failed = await readOk(
      fakeTelegramPages(messages, { pageSize: 7, failOnCall: 2 }),
      null,
    );

    assert.deepEqual(ids(failed), idsOf(6, 7, 8, 9, 10, 11, 12));
    assert.deepEqual(failed.cursor, { passTopId: 12, resumeBeforeId: 6 });
    assert.ok(failed.error instanceof Error);

    const resumed = await readOk(
      fakeTelegramPages(messages, { pageSize: 7 }),
      failed.cursor,
    );

    assert.deepEqual(ids(resumed), idsOf(1, 2, 3, 4, 5));
    assert.deepEqual(resumed.cursor, { cursorId: 12 });
  });

  test('a resumed pass keeps the cursor of earlier passes', async () => {
    const pages = fakeTelegramPages(
      new Map([[CHANNEL, history(9, (index) => 9 - index)]]),
    );

    const result = await readOk(pages, {
      cursorId: 3,
      passTopId: 9,
      resumeBeforeId: 7,
    });

    assert.deepEqual(ids(result), idsOf(4, 5, 6));
    assert.deepEqual(result.cursor, { cursorId: 9 });
  });

  test('a first page that fails writes nothing and keeps the cursor', async () => {
    const { result, batch } = await drain(
      fakeTelegramPages(new Map([[CHANNEL, [message(1, 1)]]]), {
        failOnCall: 1,
      }),
      { cursorId: 5 },
    );

    assert.equal(result.status, 'failed');
    assert.deepEqual(result.cursor, { cursorId: 5 });
    assert.equal(batch, undefined);
  });

  test('after the deadline by the clock no page is fetched and the pass continues next time', async () => {
    const messages = new Map([[CHANNEL, history(9, (index) => 9 - index)]]);
    const slow = fakeTelegramPages(messages, {
      onEachPage: TestClock.adjust(Duration.seconds(2)),
    });

    const result = await readOk(slow, null, { deadlineIn: 1000 });

    assert.deepEqual(ids(result), idsOf(7, 8, 9));
    assert.deepEqual(result.cursor, { passTopId: 9, resumeBeforeId: 7 });
    assert.equal(result.more, true);

    const late = fakeTelegramPages(messages);
    assert.deepEqual(await readOk(late, { cursorId: 4 }, { deadlineIn: 0 }), {
      publications: [],
      cursor: { cursorId: 4 },
      more: true,
    });
    assert.deepEqual(late.calls, []);
  });

  test('maps a message to a publication of the channel', async () => {
    const pages = fakeTelegramPages(
      new Map([
        [
          CHANNEL,
          [message(9119, 1, ''), message(9120, 1, '**Product Manager**')],
        ],
      ]),
    );

    const result = await readOk(pages, null);

    const author = {
      externalId: 'forhr',
      name: 'Канал forhr',
      url: 'https://t.me/forhr',
      headline: null,
    };
    assert.deepEqual(result.publications, [
      {
        externalId: 'forhr/9119',
        url: 'https://t.me/forhr/9119',
        content: '',
        publishedAt: message(9119, 1).postedAt,
        author,
      },
      {
        externalId: 'forhr/9120',
        url: 'https://t.me/forhr/9120',
        content: '**Product Manager**',
        publishedAt: message(9120, 1).postedAt,
        author,
      },
    ]);
  });

  test('a cursor of another shape is the first poll', async () => {
    const pages = fakeTelegramPages(
      new Map([[CHANNEL, history(3, (index) => 3 - index)]]),
    );

    const { result, batch } = await drain(pages, { cursorId: 'old' });

    assert.deepEqual(
      batch?.publications.map((publication) => publication.externalId),
      idsOf(1, 2, 3),
    );
    assert.deepEqual(result.cursor, { cursorId: 3 });
  });

  test('a config with an unknown field fails without reading the channel and keeps the cursor', async () => {
    const pages = fakeTelegramPages(new Map([[CHANNEL, [message(1, 1)]]]));

    const { result, batch } = await drain(
      pages,
      { cursorId: 5 },
      { config: { channel: 'geekjobs' } },
    );

    assert.equal(result.status, 'failed');
    assert.equal(
      result.error.message,
      `Config of source ${CHANNEL} is invalid`,
    );
    assert.deepEqual(result.cursor, { cursorId: 5 });
    assert.equal(batch, undefined);
    assert.deepEqual(pages.calls, []);
  });
});
