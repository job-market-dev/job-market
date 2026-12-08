import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { Apify } from '@job-market/apify';
import type { ActorRun } from '@job-market/apify';
import { authors, Db, publications, sources } from '@job-market/db';
import { eq, inArray } from 'drizzle-orm';
import { ConfigProvider, Effect, Exit, Layer } from 'effect';

import { fixtureItem, loadFixture } from '../fixtures.test-utils.ts';
import { formatSection } from '../section.ts';
import {
  LINKEDIN_POST_ACTOR_ID,
  linkedinPostReader,
  parsePostUrl,
} from './linkedin-post.ts';

const KEY = 'enricher-test-linkedin';
const COLLECTED_ID = '7000000000000000043';
const OTHER_CONNECTOR_ID = '7000000000000000044';
const EMPTY_ID = '7000000000000000045';
const FIXTURE_ID = '7525883513603076096';
const COLLECTED_BODY =
  'Jane Doe (https://www.linkedin.com/in/jane-doe)\nИщем React-разработчика';

type RecordedRun = {
  readonly actorId: string;
  readonly input: unknown;
  readonly waitSecs: number | undefined;
};

const runs: RecordedRun[] = [];
let items: readonly unknown[] = [];

const fakeApify = Layer.succeed(
  Apify,
  Apify.of({
    runActor: (actorId, input, options) => {
      runs.push({ actorId, input, waitSecs: options.waitSecs });
      return Effect.succeed<ActorRun>({ runId: 'run-1', items });
    },
    startActor: () => Effect.die('the reader does not start runs'),
    collectRun: () => Effect.die('the reader does not collect runs'),
  }),
);

const unreachableDb = Db.layer.pipe(
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/nothing',
      }),
    ),
  ),
);

function runWithDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

const removeTestRows = Effect.gen(function* () {
  const db = yield* Db;
  yield* db
    .delete(publications)
    .where(
      inArray(publications.externalId, [
        COLLECTED_ID,
        OTHER_CONNECTOR_ID,
        EMPTY_ID,
      ]),
    );
  yield* db.delete(authors).where(eq(authors.externalId, `in/${KEY}`));
  yield* db.delete(sources).where(inArray(sources.key, [KEY, `${KEY}-tg`]));
});

before(async () => {
  await runWithDb(
    Effect.gen(function* () {
      yield* removeTestRows;
      const db = yield* Db;
      const [linkedin, telegram] = yield* db
        .insert(sources)
        .values([
          {
            connector: 'linkedin',
            key: KEY,
            platform: 'linkedin',
            name: 'React в Европе',
          },
          {
            connector: 'open-telegram',
            key: `${KEY}-tg`,
            platform: 'geekjobs',
            name: 'Канал',
          },
        ])
        .returning({ id: sources.id });
      const [author] = yield* db
        .insert(authors)
        .values({
          connector: 'linkedin',
          externalId: `in/${KEY}`,
          name: 'Jane Doe',
          url: 'https://www.linkedin.com/in/jane-doe',
        })
        .returning({ id: authors.id });
      assert.ok(
        linkedin !== undefined &&
          telegram !== undefined &&
          author !== undefined,
      );
      const common = {
        postedAt: new Date('2026-11-20T10:00:00.000Z'),
        contentHash: 'hash',
      };
      yield* db.insert(publications).values([
        {
          ...common,
          sourceId: linkedin.id,
          connector: 'linkedin',
          externalId: COLLECTED_ID,
          url: `https://www.linkedin.com/feed/update/urn:li:activity:${COLLECTED_ID}`,
          content:
            'Ищем React-разработчика' +
            formatSection(
              'Вакансия LinkedIn',
              'https://www.linkedin.com/jobs/view/1/',
              'Описание',
            ),
          authorId: author.id,
        },
        {
          ...common,
          sourceId: linkedin.id,
          connector: 'linkedin',
          externalId: EMPTY_ID,
          url: `https://www.linkedin.com/feed/update/urn:li:activity:${EMPTY_ID}`,
          content: '',
        },
        {
          ...common,
          sourceId: telegram.id,
          connector: 'open-telegram',
          externalId: OTHER_CONNECTOR_ID,
          url: 'https://t.me/channel/1',
          content: 'Пост из телеграма',
        },
      ]);
    }),
  );
});

after(async () => {
  await runWithDb(removeTestRows);
});

beforeEach(() => {
  runs.length = 0;
  items = [];
});

async function bodies(
  ids: readonly string[],
  db: Layer.Layer<Db, unknown> = Db.layer,
): Promise<ReadonlyMap<string, string>> {
  const exit = await Effect.runPromiseExit(
    linkedinPostReader.pipe(
      Effect.flatMap((reader) => reader.fetch(ids)),
      Effect.provide([fakeApify, db]),
    ),
  );
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

describe('parsePostUrl', () => {
  const cases: [string, string | null][] = [
    [
      'https://www.linkedin.com/posts/twinby_%D1%81%D0%B5-activity-7525883513603076096-IOJy?utm_source=share&utm_medium=member_desktop',
      FIXTURE_ID,
    ],
    [
      'https://www.linkedin.com/feed/update/urn:li:activity:7302346926123798528',
      '7302346926123798528',
    ],
    [
      'https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A7302346926123798528/',
      '7302346926123798528',
    ],
    [
      'https://www.linkedin.com/posts/%D0%B2%D0%B0%D0%BA%D0%B0%D0%BD%D1%81%D0%B8%D1%8F-share-7523022657647177728-soyO/?utm_source=share',
      'share:7523022657647177728',
    ],
    [
      'https://www.linkedin.com/feed/update/urn:li:share:7523022657647177728/',
      'share:7523022657647177728',
    ],
    ['https://www.linkedin.com/in/jane-doe', null],
    ['https://www.linkedin.com/jobs/view/4479627327/', null],
    ['https://example.com/posts/x-activity-1-a', null],
  ];
  for (const [url, id] of cases) {
    test(`${url} → ${String(id)}`, () => {
      assert.equal(parsePostUrl(url), id);
    });
  }
});

describe('linkedinPostReader', () => {
  test('takes a collected LinkedIn post with its author and without appended sections, and runs no actor', async () => {
    const result = await bodies([COLLECTED_ID]);

    assert.deepEqual(result, new Map([[COLLECTED_ID, COLLECTED_BODY]]));
    assert.deepEqual(runs, []);
  });

  test('takes a collected post without text as no data and runs no actor', async () => {
    const result = await bodies([EMPTY_ID]);

    assert.deepEqual(result, new Map());
    assert.deepEqual(runs, []);
  });

  test('reads with the actor the posts that the linkedin connector did not collect', async () => {
    items = loadFixture('post-detail');

    const result = await bodies([COLLECTED_ID, OTHER_CONNECTOR_ID, FIXTURE_ID]);

    assert.deepEqual(runs, [
      {
        actorId: LINKEDIN_POST_ACTOR_ID,
        input: { post_urls: [OTHER_CONNECTOR_ID, FIXTURE_ID] },
        waitSecs: 60,
      },
    ]);
    assert.equal(result.get(COLLECTED_ID), COLLECTED_BODY);
    assert.match(
      result.get(FIXTURE_ID) ?? '',
      /^Twinby \(https:\/\/www\.linkedin\.com\/company\/twinby\/posts\)\nСейчас мы в поиске/u,
    );
  });

  test('reads every post with the actor when the database does not answer', async () => {
    items = loadFixture('post-detail');

    const result = await bodies([COLLECTED_ID, FIXTURE_ID], unreachableDb);

    assert.deepEqual(runs, [
      {
        actorId: LINKEDIN_POST_ACTOR_ID,
        input: { post_urls: [COLLECTED_ID, FIXTURE_ID] },
        waitSecs: 60,
      },
    ]);
    assert.deepEqual([...result.keys()], [FIXTURE_ID]);
  });

  test('returns no data for a post the actor did not find or that has no text', async () => {
    const empty = fixtureItem('post-detail');
    const post: unknown = empty['post'];
    assert.ok(typeof post === 'object' && post !== null);
    items = [
      ...loadFixture('post-detail-not-found'),
      { ...empty, post: { ...post, text: '' } },
    ];

    const result = await bodies(['7000000000000000001', FIXTURE_ID]);

    assert.deepEqual(result, new Map());
  });

  test('reads the other posts when the actor fails one of them', async () => {
    const missing = 'share:7518125194314571776';
    items = [
      {
        message: 'No post found or wrong input',
        errorDetails: 'error, try again later',
        input:
          'https://www.linkedin.com/feed/update/urn:li:share:7518125194314571776',
      },
      ...loadFixture('post-detail'),
    ];

    const result = await bodies([missing, FIXTURE_ID]);

    assert.deepEqual([...result.keys()], [FIXTURE_ID]);
  });

  test('asks the actor for a post linked by share and recognizes it by share_urn', async () => {
    items = loadFixture('post-detail');
    const shareId = 'share:7525883512286294017';

    const result = await bodies([shareId]);

    assert.deepEqual(runs, [
      {
        actorId: LINKEDIN_POST_ACTOR_ID,
        input: {
          post_urls: [
            'https://www.linkedin.com/feed/update/urn:li:share:7525883512286294017',
          ],
        },
        waitSecs: 60,
      },
    ]);
    assert.deepEqual([...result.keys()], [shareId]);
  });
});
