import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { FeatureDoc } from '../feature-docs.ts';
import type { Reach } from '../reach.ts';
import {
  checkCodeSections,
  featureFilesOf,
  featuresOfFiles,
  mapBlockOf,
} from '../structure.ts';

const PAGE = 'apps/web/src/app/(site)/jobs/page.tsx';

const reach: Reach = {
  entryPoints: [PAGE],
  services: [],
  filesOf: (entryPoint) =>
    new Set(entryPoint === PAGE ? [PAGE, 'packages/jobs/src/jobs.ts'] : []),
  unreachable: [],
};

const jobs: FeatureDoc = {
  path: 'docs/architecture/features/jobs.md',
  codePaths: [PAGE, 'vercel.json'],
};

describe('mapBlockOf', () => {
  test('page drops route groups', () => {
    assert.equal(mapBlockOf(PAGE), 'page /jobs');
  });

  test('root page is /', () => {
    assert.equal(mapBlockOf('apps/web/src/app/page.tsx'), 'page /');
  });

  test('route drops the api prefix', () => {
    assert.equal(
      mapBlockOf('apps/web/src/app/api/cron/boards/route.ts'),
      'route cron/boards',
    );
  });

  test('layout has no block', () => {
    assert.equal(mapBlockOf('apps/web/src/app/geo/layout.tsx'), undefined);
  });
});

describe('featureFilesOf', () => {
  test('entry points expand to their reach, other paths stay as is', () => {
    assert.deepEqual(featureFilesOf(jobs, reach), [
      PAGE,
      'packages/jobs/src/jobs.ts',
      'vercel.json',
    ]);
  });
});

describe('featuresOfFiles', () => {
  test('feature is hit by its reached file, its code path or its own page', () => {
    const hits = featuresOfFiles([jobs], reach, [
      'packages/jobs/src/jobs.ts',
      'vercel.json',
      'docs/architecture/features/jobs.md',
      'packages/other/src/other.ts',
    ]);
    assert.deepEqual(hits.get(jobs.path), [
      'packages/jobs/src/jobs.ts',
      'vercel.json',
      'docs/architecture/features/jobs.md',
    ]);
  });

  test('file under a directory from «Код» hits the feature', () => {
    const workflows: FeatureDoc = {
      path: 'docs/architecture/features/ci.md',
      codePaths: ['.github/workflows'],
    };
    const hits = featuresOfFiles([workflows], reach, [
      '.github/workflows/ci.yml',
    ]);
    assert.deepEqual(hits.get(workflows.path), ['.github/workflows/ci.yml']);
  });

  test('unrelated change hits nothing', () => {
    const hits = featuresOfFiles([jobs], reach, ['README.md']);
    assert.equal(hits.size, 0);
  });
});

describe('checkCodeSections', () => {
  test('source file that is not an entry point is an error', () => {
    const errors: string[] = [];
    checkCodeSections(
      [{ path: jobs.path, codePaths: ['packages/jobs/src/jobs.ts'] }],
      errors,
    );
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? '', /packages\/jobs\/src\/jobs\.ts — не точка входа/u);
  });

  test('source directory is an error', () => {
    const errors: string[] = [];
    checkCodeSections(
      [{ path: jobs.path, codePaths: ['packages/jobs/src'] }],
      errors,
    );
    assert.equal(errors.length, 1);
  });

  test('entry points and config files are allowed', () => {
    const errors: string[] = [];
    checkCodeSections([jobs], errors);
    assert.deepEqual(errors, []);
  });
});
