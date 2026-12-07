import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ApifyRequestError } from '@job-market/apify';
import { Enricher, ReadError, Readers, ShortLinks } from '@job-market/enricher';
import type { Reader } from '@job-market/enricher';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';

import type { SourceRead } from './contract.ts';
import { LinkReader } from './link-reading.ts';

const readLinks = (read: SourceRead, deadline: number) =>
  Effect.flatMap(LinkReader, (reader) => reader.readLinks(read, deadline));

const JOB_URL = 'https://www.linkedin.com/jobs/view/4479627327';
const POST_URL =
  'https://www.linkedin.com/posts/jane_hiring-activity-7330988768578920448-Je01';
const ENOUGH_TIME = 10 * 60_000;

type CountingReader = Reader & {
  readonly calls: readonly (readonly string[])[];
};

function countingReader(
  kind: string,
  parseUrl: (url: string) => string | null,
  items: Readonly<Record<string, string>>,
  failCalls = 0,
): CountingReader {
  const calls: (readonly string[])[] = [];
  return {
    kind,
    label: kind,
    parseUrl,
    calls,
    fetch: (ids) =>
      Effect.suspend(() => {
        calls.push(ids);
        if (calls.length <= failCalls) {
          return Effect.fail(
            new ReadError({
              reader: kind,
              cause: new Error(
                `Fake reader failed on call ${String(calls.length)}`,
              ),
            }),
          );
        }
        return Effect.succeed(
          new Map(
            ids.flatMap((id) => {
              const body = items[id];
              return body === undefined ? [] : [[id, body] as const];
            }),
          ),
        );
      }),
  };
}

function jobReader(failCalls = 0): CountingReader {
  return countingReader(
    'linkedin-job',
    (url) => /linkedin\.com\/jobs\/view\/(\d+)/u.exec(url)?.[1] ?? null,
    { '4479627327': 'Product Manager · Acme\nВести продукт.' },
    failCalls,
  );
}

function postReader(): CountingReader {
  return countingReader(
    'linkedin-post',
    (url) => /activity-(\d+)/u.exec(url)?.[1] ?? null,
    { '7330988768578920448': 'Нанимаем дизайнера.' },
  );
}

async function readText(
  text: string,
  readers: readonly Reader[],
  deadline = ENOUGH_TIME,
) {
  const enricher = Enricher.layerWithoutDependencies.pipe(
    Layer.provide(Layer.succeed(Readers, Readers.of(readers))),
    Layer.provide(
      Layer.succeed(ShortLinks, { expand: () => Effect.succeed(null) }),
    ),
  );
  const {
    publications: [publication],
  } = await Effect.runPromise(
    readLinks(
      {
        publications: [
          {
            externalId: 'forhr/1',
            url: 'https://t.me/forhr/1',
            content: text,
            publishedAt: null,
            author: null,
          },
        ],
        cursor: null,
      },
      deadline,
    ).pipe(
      Effect.provide(LinkReader.layerWithoutDependencies),
      Effect.provide(enricher),
      Effect.provide(TestClock.layer()),
    ),
  );
  assert.ok(publication?.linked !== undefined);
  return publication.linked;
}

describe('readLinks', () => {
  test('appends what the link holds and reports the link', async () => {
    const linked = await readText(`Вакансия ${JOB_URL}`, [jobReader()]);

    assert.match(linked.content, /Вести продукт\./u);
    assert.deepEqual(linked.links, [
      {
        url: JOB_URL,
        targetUrl: null,
        status: 'read',
        reader: 'linkedin-job',
        error: null,
      },
    ]);
  });

  test('retries a failed link and reads it on the third call', async () => {
    const reader = jobReader(2);

    const linked = await readText(`Вакансия ${JOB_URL}`, [reader]);

    assert.equal(reader.calls.length, 3);
    assert.equal(linked.links[0]?.status, 'read');
  });

  test('a link that never reads leaves the text without a section and keeps the error in one line', async () => {
    const reader = jobReader(10);

    const linked = await readText(`Вакансия ${JOB_URL}`, [reader]);

    assert.equal(reader.calls.length, 3);
    assert.equal(linked.content, `Вакансия ${JOB_URL}`);
    assert.deepEqual(linked.links[0], {
      url: JOB_URL,
      targetUrl: null,
      status: 'failed',
      reader: 'linkedin-job',
      error: 'Reader linkedin-job failed: Fake reader failed on call 3',
    });
  });

  test('a retry keeps the section that was read and reads only the rest', async () => {
    const job = jobReader(1);
    const post = postReader();

    const linked = await readText(`Вакансия ${JOB_URL} и пост ${POST_URL}`, [
      job,
      post,
    ]);

    assert.equal(job.calls.length, 2);
    assert.equal(post.calls.length, 1);
    assert.deepEqual(
      linked.links.map((link) => link.status),
      ['read', 'read'],
    );
    assert.match(linked.content, /Нанимаем дизайнера\./u);
  });

  test('does not retry when the deadline is less than a minute away by the clock', async () => {
    const reader = jobReader(10);

    await readText(`Вакансия ${JOB_URL}`, [reader], 30_000);

    assert.equal(reader.calls.length, 1);
  });

  test('does not retry when Apify is out of credits', async () => {
    const calls: (readonly string[])[] = [];
    const reader: Reader = {
      kind: 'linkedin-job',
      label: 'Вакансия LinkedIn',
      parseUrl: (url) => /jobs\/view\/(\d+)/u.exec(url)?.[1] ?? null,
      fetch: (ids) =>
        Effect.suspend(() => {
          calls.push(ids);
          return Effect.fail(
            new ReadError({
              reader: 'linkedin-job',
              cause: new ApifyRequestError({
                actorId: 'apimaestro~linkedin-job-detail',
                statusCode: 402,
                cause: new Error('Not enough credits'),
              }),
            }),
          );
        }),
    };

    await readText(`Вакансия ${JOB_URL}`, [reader]);

    assert.equal(calls.length, 1);
  });

  test('does not call the enricher for no publications', async () => {
    const reader = jobReader();
    const enricher = Enricher.layerWithoutDependencies.pipe(
      Layer.provide(Layer.succeed(Readers, Readers.of([reader]))),
      Layer.provide(
        Layer.succeed(ShortLinks, { expand: () => Effect.succeed(null) }),
      ),
    );

    const empty = { publications: [], cursor: null };
    const read = await Effect.runPromise(
      readLinks(empty, ENOUGH_TIME).pipe(
        Effect.provide(LinkReader.layerWithoutDependencies),
        Effect.provide(enricher),
      ),
    );

    assert.equal(read, empty);
    assert.equal(reader.calls.length, 0);
  });
});
