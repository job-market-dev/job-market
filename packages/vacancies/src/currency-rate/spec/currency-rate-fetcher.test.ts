import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

import { Effect, Exit, Layer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';

import { CurrencyRateFetcher } from '../currency-rate-fetcher.ts';

const fixture = await readFile(
  new URL('../../../fixtures/currency-api-usd.json', import.meta.url),
  'utf8',
);

function fetchUsdRates(respond: (url: URL) => Response) {
  const client = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, respond(url))),
    ),
  );
  return Effect.runPromiseExit(
    CurrencyRateFetcher.use((fetcher) => fetcher.fetchUsdRates()).pipe(
      Effect.provide(
        CurrencyRateFetcher.layerWithoutDependencies.pipe(
          Layer.provide(client),
        ),
      ),
    ),
  );
}

describe('CurrencyRateFetcher', () => {
  test('turns the captured response into USD per unit of three-letter codes', async () => {
    const exit = await fetchUsdRates(
      () => new Response(fixture, { status: 200 }),
    );

    assert.ok(Exit.isSuccess(exit));
    const { date, rates } = exit.value;
    const usdRateOf = new Map(
      rates.map((rate) => [rate.currency, rate.usdRate]),
    );

    assert.equal(date, '2026-12-11');
    assert.equal(usdRateOf.get('USD'), 1);
    assert.equal(usdRateOf.get('EUR'), 1 / 0.92570158);
    assert.equal(usdRateOf.get('ARS'), 1 / 1629.55931738);
    assert.equal(usdRateOf.has('1INCH'), false);
    assert.equal(usdRateOf.has('AAVE'), false);
    assert.ok(rates.every((rate) => /^[A-Z]{3}$/u.test(rate.currency)));
  });

  test('a non-2xx status fails', async () => {
    const exit = await fetchUsdRates(() => new Response('', { status: 503 }));
    assert.ok(Exit.isFailure(exit));
  });

  test('a response off the schema fails', async () => {
    const exit = await fetchUsdRates(
      () => new Response('{"date":"11.12.2026","usd":{}}', { status: 200 }),
    );
    assert.ok(Exit.isFailure(exit));
  });
});
