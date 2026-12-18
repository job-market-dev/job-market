import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';

import { Boards } from '../../board/boards.ts';
import { Fetcher } from '../../fetcher/fetcher.ts';
import { ProviderVacancies } from '../../provider-vacancy/provider-vacancies.ts';
import {
  greenhouseJob,
  recordingQueue,
  testVacancies,
} from '../../spec/poll.test-utils.ts';
import { Scheduler } from '../scheduler.ts';

export type GreenhouseAnswer = {
  readonly status: number;
  readonly jobs: readonly ReturnType<typeof greenhouseJob>[];
};

function greenhouseAnswering(answer: (boardUrl: string) => GreenhouseAnswer) {
  const requests: string[] = [];
  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => {
      requests.push(request.url);
      const slug = request.url.split('/boards/')[1]?.split('/')[0] ?? '';
      const { status, jobs } = answer(`https://boards.greenhouse.io/${slug}`);
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ jobs }), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      );
    }),
  );
  return { http, requests };
}

export function pollWith(
  answer: (boardUrl: string) => GreenhouseAnswer,
  boardId: string,
) {
  const { http, requests } = greenhouseAnswering(answer);
  const { queue, sent } = recordingQueue();
  const scheduler = Scheduler.layerWithoutDependencies.pipe(
    Layer.provide([
      Boards.layerWithoutDependencies,
      Fetcher.layerWithoutDependencies.pipe(
        Layer.provide(
          Layer.mergeAll(
            http,
            ProviderVacancies.layerWithoutDependencies,
            testVacancies,
            queue,
          ),
        ),
      ),
    ]),
  );
  return Scheduler.use((service) => service.poll(boardId)).pipe(
    Effect.provide(scheduler),
    Effect.map((report) => ({ report, requests, sent })),
  );
}

export const twoJobs: GreenhouseAnswer = {
  status: 200,
  jobs: [greenhouseJob(1, 'Backend Engineer'), greenhouseJob(2, 'Designer')],
};

export const notFound: GreenhouseAnswer = { status: 404, jobs: [] };
