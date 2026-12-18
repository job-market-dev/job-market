import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { hasEvalsPassword } from '../evals-password.ts';

function basic(credentials: string): string {
  return `Basic ${Buffer.from(credentials).toString('base64')}`;
}

describe('evals password', () => {
  test('without a password the section is closed to everyone', () => {
    assert.equal(
      hasEvalsPassword(basic('x:'), process.env['EVALS_PASSWORD_NOT_SET']),
      false,
    );
    assert.equal(hasEvalsPassword(basic('x:'), ''), false);
  });

  test('the right password opens with any user name', () => {
    assert.equal(hasEvalsPassword(basic('anyone:secret'), 'secret'), true);
    assert.equal(hasEvalsPassword(basic(':secret'), 'secret'), true);
  });

  test('a wrong password or a broken header is refused', () => {
    assert.equal(hasEvalsPassword(basic('x:wrong'), 'secret'), false);
    assert.equal(hasEvalsPassword(null, 'secret'), false);
    assert.equal(hasEvalsPassword('Bearer secret', 'secret'), false);
    assert.equal(hasEvalsPassword(basic('secret'), 'secret'), false);
  });

  test('everything after the first colon is the password', () => {
    assert.equal(hasEvalsPassword(basic('user:pa:ss'), 'pa:ss'), true);
  });
});
