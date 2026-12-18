import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { retryAfterFailure } from '../retry-after-failure.ts';

const failure = new Error('delivery failed');

describe('retryAfterFailure', () => {
  test('повторяет через 1, 2, 4, 8, 16 минут после доставок 1–5', () => {
    const delays = [1, 2, 3, 4, 5].map((deliveryCount) =>
      retryAfterFailure(failure, { deliveryCount }),
    );
    assert.deepEqual(delays, [
      { afterSeconds: 60 },
      { afterSeconds: 120 },
      { afterSeconds: 240 },
      { afterSeconds: 480 },
      { afterSeconds: 960 },
    ]);
  });

  test('снимает сообщение после 6-й доставки', () => {
    assert.deepEqual(retryAfterFailure(failure, { deliveryCount: 6 }), {
      acknowledge: true,
    });
  });
});
