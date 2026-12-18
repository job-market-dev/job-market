import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { evalTaskOf } from '../internal/task-toml.ts';

describe('evalTaskOf', () => {
  test('a validated task has p2p, the timeout defaults to 45 minutes', () => {
    assert.deepEqual(
      evalTaskOf(
        '138',
        'id = "138"\nissue = 136\ntitle = "Выдача"\np2p = ["a.test.ts"]\n',
      ),
      {
        id: '138',
        issue: 136,
        title: 'Выдача',
        timeoutMinutes: 45,
        validated: true,
      },
    );
  });

  test('a task without p2p is not validated, a broken file is skipped', () => {
    assert.equal(
      evalTaskOf('1', 'issue = 1\ntitle = "x"\ntimeout_minutes = 120\n')
        ?.validated,
      false,
    );
    assert.equal(evalTaskOf('1', 'issue = '), undefined);
    assert.equal(evalTaskOf('1', 'title = "x"'), undefined);
  });
});
