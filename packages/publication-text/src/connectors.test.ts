import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CONNECTORS_NOTE } from './connectors.ts';

describe('CONNECTORS_NOTE', () => {
  test('names the company job board once, however many board connectors there are', () => {
    const lines = CONNECTORS_NOTE.split('\n');

    assert.equal(
      lines.filter((line) => line.startsWith('- Доска вакансий компании — '))
        .length,
      1,
    );
    assert.ok(lines.some((line) => line.startsWith('- LinkedIn — ')));
    assert.ok(lines.some((line) => line.startsWith('- Telegram-канал — ')));
  });
});
