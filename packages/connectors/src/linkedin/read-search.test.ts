import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ActorOutputError,
  ActorRunError,
  ApifyRequestError,
} from '@job-market/apify';

import { drainedAt } from '../connector.test-utils.ts';
import { DEPTH_DAYS } from '../contract.ts';
import type { SourceRead } from '../contract.ts';
import {
  fakeLinkedinSearch,
  linkedinPost,
  linkedinReading,
} from './fake-linkedin.test-utils.ts';
import type { FakeLinkedinSearch } from './fake-linkedin.test-utils.ts';
import { Linkedin } from './linkedin.ts';
import type { LinkedinCursor } from './read-search.ts';

const NOW = new Date('2026-11-20T12:00:00.000Z');
const SINCE = new Date(NOW.getTime() - DEPTH_DAYS * 24 * 60 * 60 * 1000);
const CONFIG = { queries: ['hiring react developer'], maxPosts: 50 };

const post = (id: number, overrides = {}) => linkedinPost(id, NOW, overrides);

async function drain(
  search: FakeLinkedinSearch,
  cursor: unknown = null,
  deadlineIn = 90_000,
  config: unknown = CONFIG,
) {
  return drainedAt(
    Linkedin,
    linkedinReading(search),
    { connector: 'linkedin', key: 'manual', config, cursor },
    { now: NOW, deadline: NOW.getTime() + deadlineIn },
  );
}

async function readOk(
  search: FakeLinkedinSearch,
  cursor: LinkedinCursor | null = null,
  deadlineIn?: number,
): Promise<SourceRead> {
  const { result, batch } = await drain(search, cursor, deadlineIn);
  assert.ok(batch !== undefined, 'nothing is written');
  return {
    publications: batch.publications,
    cursor: result.cursor,
    more: result.status === 'more',
    ...(result.status === 'failed' ? { error: result.error } : {}),
  };
}

describe('Linkedin reading', () => {
  test('a finished search gives its posts and no cursor', async () => {
    const search = fakeLinkedinSearch(
      Array.from({ length: 30 }, (_, index) => post(index)),
    );

    const result = await readOk(search);

    assert.equal(result.publications.length, 30);
    assert.equal(result.cursor, null);
    assert.equal(result.more, false);
    assert.deepEqual(search.started, [CONFIG]);
  });

  test('waits for the run until the deadline but not longer than a minute', async () => {
    const long = fakeLinkedinSearch([]);
    const short = fakeLinkedinSearch([]);

    await readOk(long, null, 90_000);
    await readOk(short, null, 30_500);

    assert.deepEqual(long.collected, [{ runId: 'run-1', waitSecs: 60 }]);
    assert.deepEqual(short.collected, [{ runId: 'run-1', waitSecs: 30 }]);
  });

  test('a search longer than the deadline returns its run id to wait for next time', async () => {
    const result = await readOk(fakeLinkedinSearch('running'));

    assert.deepEqual(result, {
      publications: [],
      cursor: { runId: 'run-1' },
      more: true,
    });
  });

  test('a call with the run id waits for that run and does not start a new one', async () => {
    const search = fakeLinkedinSearch([post(1)]);

    const result = await readOk(search, { runId: 'run-7' });

    assert.equal(result.publications.length, 1);
    assert.equal(search.started.length, 0);
    assert.deepEqual(
      search.collected.map((run) => run.runId),
      ['run-7'],
    );
  });

  test('a failed run drops the cursor, so the next call starts a new search', async () => {
    const failed = new ActorRunError({ runId: 'run-7', status: 'FAILED' });

    const result = await readOk(
      fakeLinkedinSearch([], { collectFails: failed }),
      {
        runId: 'run-7',
      },
    );

    assert.deepEqual(result, {
      publications: [],
      cursor: null,
      more: false,
      error: failed,
    });
  });

  test('a search that does not start fails the poll, writes nothing and keeps the cursor', async () => {
    const refused = new ApifyRequestError({
      actorId: 'harvestapi~linkedin-post-search',
      statusCode: 402,
      cause: new Error('402'),
    });

    const { result, batch } = await drain(
      fakeLinkedinSearch([], { startFails: refused }),
    );

    assert.deepEqual(result, {
      status: 'failed',
      inserted: 0,
      pendingIds: [],
      cursor: null,
      error: refused,
    });
    assert.equal(batch, undefined);
  });

  test('a run whose output cannot be read drops the cursor, so the next call starts a new search', async () => {
    const unreadable = new ActorOutputError({
      index: 0,
      runId: 'run-7',
      cause: new Error('unexpected shape'),
    });

    const result = await readOk(
      fakeLinkedinSearch([], { collectFails: unreadable }),
      {
        runId: 'run-7',
      },
    );

    assert.deepEqual(result, {
      publications: [],
      cursor: null,
      more: false,
      error: unreadable,
    });
  });

  test('after the deadline no search is started and the cursor stays', async () => {
    const search = fakeLinkedinSearch([post(1)]);

    const result = await readOk(search, { runId: 'run-7' }, 0);

    assert.deepEqual(result, {
      publications: [],
      cursor: { runId: 'run-7' },
      more: true,
    });
    assert.equal(search.started.length, 0);
    assert.equal(search.collected.length, 0);
  });

  test('maps a post: id without prefix, author by profile path with headline', async () => {
    const company = post(2, {
      author: {
        name: 'Acme',
        url: 'https://www.linkedin.com/company/acme/',
        headline: null,
        publicIdentifier: null,
      },
    });
    const old = post(3, { postedAt: new Date(SINCE.getTime() - 1) });

    const result = await readOk(fakeLinkedinSearch([post(1), company, old]));

    assert.deepEqual(result.publications, [
      {
        externalId: post(1).id,
        url: post(1).url,
        content: 'Hiring #1',
        publishedAt: post(1).postedAt,
        author: {
          externalId: 'in/jane-doe',
          name: 'Jane Doe',
          url: 'https://www.linkedin.com/in/jane-doe',
          headline: 'Hiring at Acme',
        },
      },
      {
        externalId: company.id,
        url: company.url,
        content: 'Hiring #2',
        publishedAt: company.postedAt,
        author: {
          externalId: 'company/acme',
          name: 'Acme',
          url: 'https://www.linkedin.com/company/acme/',
          headline: null,
        },
      },
    ]);
  });
});
