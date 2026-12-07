import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ActorOutputError,
  ActorRunError,
  Apify,
  ApifyRequestError,
} from '@job-market/apify';
import type { ActorRun } from '@job-market/apify';
import { Effect, Exit, Layer, Option } from 'effect';

import { LinkedinSearch } from './linkedin-search.ts';
import type { LinkedinSearchShape } from './linkedin-search.ts';

type Answers = {
  readonly started?: ApifyRequestError;
  readonly collected?: Effect.Effect<
    ActorRun | 'running',
    ApifyRequestError | ActorRunError
  >;
};

type Calls = {
  readonly inputs: Readonly<Record<string, unknown>>[];
  readonly waits: (number | undefined)[];
};

function withFakeApify<A, E>(
  answers: Answers,
  use: (search: LinkedinSearchShape) => Effect.Effect<A, E>,
): { readonly run: Promise<Exit.Exit<A, E>>; readonly calls: Calls } {
  const calls: Calls = { inputs: [], waits: [] };
  const apify = Layer.succeed(
    Apify,
    Apify.of({
      startActor: (_actorId, input) => {
        calls.inputs.push(input);
        return answers.started === undefined
          ? Effect.succeed('run-1')
          : Effect.fail(answers.started);
      },
      collectRun: (_runId, waitSecs) => {
        calls.waits.push(waitSecs);
        return (
          answers.collected ?? Effect.succeed({ runId: 'run-1', items: [] })
        );
      },
      runActor: () => Effect.die('the search does not run actors to the end'),
    }),
  );
  const run = Effect.runPromiseExit(
    LinkedinSearch.use(use).pipe(
      Effect.provide(
        LinkedinSearch.layerWithoutDependencies.pipe(Layer.provide(apify)),
      ),
    ),
  );
  return { run, calls };
}

function postItem(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: 'post',
    id: '7330988768578920448',
    linkedinUrl:
      'https://www.linkedin.com/posts/nickbennett05_hiring-activity-7330988768578920448-Je01',
    content: "I'm #hiring. See the details below.",
    author: {
      publicIdentifier: 'nickbennett05',
      name: 'Nick Bennett',
      linkedinUrl: 'https://www.linkedin.com/in/nickbennett05',
      info: 'UX Leadership at Amazon',
    },
    postedAt: {
      timestamp: 1_747_843_925_614,
      date: '2025-05-21T16:12:05.614Z',
    },
    ...overrides,
  };
}

const QUERY = { queries: ['hiring react developer'], maxPosts: 20 };

async function collect(answers: Answers) {
  const { run, calls } = withFakeApify(answers, (search) =>
    search.collect('run-1', 30),
  );
  return { exit: await run, calls };
}

async function failure(answers: Answers): Promise<unknown> {
  const { exit } = await collect(answers);
  return Option.getOrUndefined(Exit.findErrorOption(exit));
}

function finished(items: readonly unknown[]) {
  return Effect.succeed({ runId: 'run-1', items });
}

describe('LinkedinSearch', () => {
  test('starts the post search actor with the source filters and nothing paid extra', async () => {
    const { run, calls } = withFakeApify({}, (search) =>
      search.start({
        queries: ['hiring react', 'react remote'],
        maxPosts: 20,
        postedLimit: 'week',
        sortBy: 'date',
      }),
    );

    assert.deepEqual(await run, Exit.succeed('run-1'));
    assert.deepEqual(calls.inputs, [
      {
        searchQueries: ['hiring react', 'react remote'],
        maxPosts: 20,
        postedLimit: 'week',
        sortBy: 'date',
        profileScraperMode: 'short',
        scrapeReactions: false,
        scrapeComments: false,
      },
    ]);
  });

  test('leaves unset filters out of the actor input', async () => {
    const { run, calls } = withFakeApify({}, (search) => search.start(QUERY));
    await run;

    const [input] = calls.inputs;
    assert.ok(input !== undefined);
    assert.ok(!('postedLimit' in input));
    assert.ok(!('sortBy' in input));
  });

  test('a search that does not start fails with the Apify error', async () => {
    const refused = new ApifyRequestError({
      actorId: 'harvestapi~linkedin-post-search',
      statusCode: 402,
      cause: new Error('402'),
    });

    const { run } = withFakeApify({ started: refused }, (search) =>
      search.start(QUERY),
    );

    assert.equal(
      Option.getOrUndefined(Exit.findErrorOption(await run)),
      refused,
    );
  });

  test('waits for the run as long as asked and reports a run still going', async () => {
    const { exit, calls } = await collect({
      collected: Effect.succeed('running'),
    });

    assert.deepEqual(exit, Exit.succeed('running'));
    assert.deepEqual(calls.waits, [30]);
  });

  test('a run that finished without success fails with its ActorRunError', async () => {
    const failed = new ActorRunError({ runId: 'run-1', status: 'FAILED' });

    const error = await failure({ collected: Effect.fail(failed) });

    assert.equal(error, failed);
  });

  test('parses the posts and skips items that are not posts', async () => {
    const { exit } = await collect({
      collected: finished([postItem(), { type: 'comment', id: 'c1' }]),
    });

    assert.ok(Exit.isSuccess(exit));
    assert.deepEqual(exit.value, [
      {
        id: '7330988768578920448',
        url: 'https://www.linkedin.com/posts/nickbennett05_hiring-activity-7330988768578920448-Je01',
        content: "I'm #hiring. See the details below.",
        postedAt: new Date('2025-05-21T16:12:05.614Z'),
        author: {
          name: 'Nick Bennett',
          url: 'https://www.linkedin.com/in/nickbennett05',
          headline: 'UX Leadership at Amazon',
          publicIdentifier: 'nickbennett05',
        },
      },
    ]);
  });

  test('an item of unexpected shape fails the read with ActorOutputError', async () => {
    const error = await failure({
      collected: finished([postItem(), postItem({ id: 42 })]),
    });

    assert.ok(error instanceof ActorOutputError);
    assert.match(error.message, /Item 1 of run run-1/u);
  });
});
