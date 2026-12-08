import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { Schema } from 'effect';

import type { AshbyJob } from './ashby-boards.ts';
import { ashbyJob } from './fake-ashby.test-utils.ts';
import { jobContent } from './job-content.ts';

const { descriptionHtml } = Schema.decodeUnknownSync(
  Schema.Struct({ descriptionHtml: Schema.String }),
)(
  JSON.parse(
    readFileSync(
      new URL('fixtures/perplexity-job.json', import.meta.url),
      'utf8',
    ),
  ),
);

const terms = (job: AshbyJob): string[] => {
  const lines = jobContent(job).split('\n');
  return lines.slice(1, lines.indexOf(''));
};

describe('ashby jobContent', () => {
  test('a real Perplexity job starts with the title and the terms, then the description', () => {
    const lines = jobContent(ashbyJob({ descriptionHtml })).split('\n');

    assert.deepEqual(lines.slice(0, 7), [
      '# Product Marketing Manager, Partnerships',
      'Локация: San Francisco; New York City',
      'Формат работы: гибрид',
      'Занятость: полная',
      'Отдел: Marketing & Communications',
      'Зарплата: $190K – $250K • Offers Equity',
      '',
    ]);
    assert.match(lines[7] ?? '', /^Perplexity is revolutionizing/u);
    assert.ok(lines.includes('## Responsibilities'));
    assert.ok(!lines.includes('-'), 'no empty list items');
    assert.ok(lines.some((line) => line.includes('0>1 role')));
    assert.ok(!lines.some((line) => /<\/?[a-z]/iu.test(line)));
  });

  test('a team named otherwise follows the department', () => {
    assert.ok(
      terms(ashbyJob({ department: 'Engineering', team: 'Platform' })).includes(
        'Отдел: Engineering / Platform',
      ),
    );
    assert.ok(
      terms(
        ashbyJob({ department: 'Engineering', team: 'Engineering' }),
      ).includes('Отдел: Engineering'),
    );
  });

  test('no workplace type gives no line, an unknown one is written as is', () => {
    assert.ok(
      !terms(ashbyJob({ workplaceType: null })).some((line) =>
        line.startsWith('Формат'),
      ),
    );
    assert.ok(
      terms(ashbyJob({ workplaceType: 'Flexible' })).includes(
        'Формат работы: Flexible',
      ),
    );
  });

  test('without a location and terms the description follows the title', () => {
    const job = ashbyJob({
      location: null,
      secondaryLocations: [],
      workplaceType: null,
      employmentType: null,
      department: null,
      team: null,
      compensation: null,
      descriptionHtml: '<p>R&amp;D team</p>',
    });

    assert.equal(
      jobContent(job),
      '# Product Marketing Manager, Partnerships\n\nR&D team',
    );
  });
});
