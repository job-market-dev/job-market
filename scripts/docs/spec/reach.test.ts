import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { isEntryPoint, traceReach } from '../reach.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures/reach');
const PAGE = 'apps/web/src/app/jobs/page.tsx';

describe('traceReach', () => {
  const reach = traceReach(FIXTURE, ['packages/db']);

  test('entry points are page/layout/route files under the app dir', () => {
    assert.deepEqual(reach.entryPoints, [PAGE]);
  });

  test('files of an entry point stop at shared code and follow shorthand properties', () => {
    assert.deepEqual(
      [...reach.filesOf(PAGE)].toSorted(),
      [
        'apps/web/src/app/jobs/page.tsx',
        'apps/web/src/count-jobs.ts',
        'apps/web/src/list-jobs.ts',
      ],
    );
  });

  test('unreachable skips barrels, test utils and files reached from shared code', () => {
    assert.deepEqual(reach.unreachable, ['apps/web/src/orphan.ts']);
  });

  test('services are classes extending Context.Service', () => {
    assert.deepEqual(reach.services, ['Db']);
  });
});

describe('isEntryPoint', () => {
  test('route and layout in the app dir are entry points', () => {
    assert.equal(isEntryPoint('apps/web/src/app/api/jobs/route.ts'), true);
    assert.equal(isEntryPoint('apps/web/src/app/(site)/layout.tsx'), true);
  });

  test('other files are not entry points', () => {
    assert.equal(isEntryPoint('apps/web/src/app/jobs/jobs-list.tsx'), false);
    assert.equal(isEntryPoint('apps/web/src/page.tsx'), false);
  });
});
