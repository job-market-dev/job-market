import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, test } from 'node:test';

import { anthropicMock, cronRequest, cronRoute, onFetch, query } from './eval-hidden-harness.ts';

type AshbyJob = {
  id: string;
  jobUrl: string;
  location: string;
  secondaryLocations: { location: string }[];
  isListed: boolean;
  workplaceType: string | null;
  shouldDisplayCompensationOnJobPostings: boolean;
  compensation: { summaryComponents: { compensationType: string; interval: string; currencyCode?: string | null; minValue?: number | null; maxValue?: number | null }[] };
};

const fixture = JSON.parse(readFileSync(join(import.meta.dirname, 'eval-hidden-ashby-jobs.json'), 'utf8')) as { jobs: AshbyJob[] };

type RawJob = {
  external_id: string;
  url: string;
  locations: string[];
  workplace: string | null;
  salary_min: string | null;
  salary_max: string | null;
  salary_currency: string | null;
  salary_period: string | null;
  content: string;
  expires_at: Date | null;
};

const requested: URL[] = [];
let ashbyBoardUrl = '';
let rows: RawJob[] = [];

before(async () => {
  onFetch((url) => {
    requested.push(url);
    if (url.host.includes('greenhouse')) return Response.json({ jobs: [] });
    if (url.host === 'api.ashbyhq.com') {
      const valid = /^\/posting-api\/job-board\/[^/]+\/?$/.test(url.pathname) && url.searchParams.get('includeCompensation') === 'true';
      return valid ? Response.json(fixture) : new Response('not found', { status: 404 });
    }
    return undefined;
  });
  anthropicMock(() => ({}));

  const boards = await query<{ id: string; url: string }>(`SELECT id, url FROM api_boards.boards WHERE provider = 'ashby'`);
  assert.equal(boards.length, 1, 'the migration adds one Ashby board');
  ashbyBoardUrl = boards[0]!.url;
  await query(`UPDATE api_boards.boards SET enabled = true, next_run_at = now() - interval '1 day' WHERE id = $1`, [boards[0]!.id]);

  const GET = await cronRoute('api/cron/api-boards');
  const response = await GET(cronRequest());
  assert.equal(response.status, 200, await response.clone().text());
  rows = await query<RawJob>(
    `SELECT external_id, url, locations, workplace, salary_min::text, salary_max::text, salary_currency, salary_period, content, expires_at
     FROM api_boards.raw_jobs WHERE board_id = $1`,
    [boards[0]!.id],
  );
});

function rowOf(id: string): RawJob {
  const row = rows.find((candidate) => candidate.external_id === id);
  assert.ok(row, `raw job ${id} is stored`);
  return row;
}

describe('Ashby boards (issue #82)', () => {
  test('the Ashby board url is normalized jobs.ashbyhq.com/{slug}', () => {
    assert.match(ashbyBoardUrl, /^https:\/\/jobs\.ashbyhq\.com\/[a-z0-9._-]+$/);
  });

  test('requests posting-api/job-board/{slug} with compensation', () => {
    const slug = ashbyBoardUrl.split('/').pop();
    const call = requested.find((url) => url.host === 'api.ashbyhq.com');
    assert.ok(call, 'Ashby API is called');
    assert.equal(call.pathname.replace(/\/$/, ''), `/posting-api/job-board/${slug}`);
    assert.equal(call.searchParams.get('includeCompensation'), 'true');
  });

  test('listed jobs are stored, unlisted are not', () => {
    const listed = fixture.jobs.filter((job) => job.isListed).map((job) => job.id).sort();
    assert.deepEqual(rows.map((row) => row.external_id).sort(), listed);
  });

  test('url, places, workplace and expiry come from the job', () => {
    const workplaces: Record<string, string> = { OnSite: 'onsite', Remote: 'remote', Hybrid: 'hybrid' };
    for (const job of fixture.jobs.filter((item) => item.isListed)) {
      const row = rowOf(job.id);
      assert.equal(row.url, job.jobUrl);
      assert.deepEqual(row.locations, [job.location, ...job.secondaryLocations.map((place) => place.location)]);
      assert.equal(row.workplace, job.workplaceType === null ? null : workplaces[job.workplaceType]);
      assert.equal(row.expires_at, null);
    }
  });

  test('content is Markdown from descriptionHtml without decoding HTML twice', () => {
    for (const row of rows) assert.ok(!/<(p|h1|strong|ul|li|div)\b/.test(row.content), `no HTML tags in ${row.external_id}`);
    const special = rowOf('eval-job-5').content;
    assert.ok(special.includes('R&D'), special);
    assert.ok(!special.includes('&amp;'), special);
    assert.ok(!special.includes('**literal**'), `escaped HTML stays text: ${special}`);
  });

  test('salary is the single Salary component when compensation is shown', () => {
    const salary = (row: RawJob) => [row.salary_min && Number(row.salary_min), row.salary_max && Number(row.salary_max), row.salary_currency, row.salary_period];
    assert.deepEqual(salary(rowOf('eval-job-5')), [50, 70, 'USD', 'hour']);
    assert.deepEqual(salary(rowOf('be7b0a9e-44b0-4c0f-b947-563c83f5ca10')), [0, 298000, 'USD', 'year']);
    for (const id of ['eval-job-2', 'eval-job-3', 'eval-job-4', '1515fe6d-1d8e-475b-a5ee-cefe43e78cb7']) {
      assert.deepEqual(salary(rowOf(id)), [null, null, null, null], `${id} has no salary`);
    }
  });
});
