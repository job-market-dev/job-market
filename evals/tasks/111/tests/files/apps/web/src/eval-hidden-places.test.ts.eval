import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import {
  anthropicMock,
  createDisabledBoard,
  cronRequest,
  cronRoute,
  insertRawJob,
  onFetch,
  query,
} from './eval-hidden-harness.ts';

const BERLIN = 2_950_159;

function place(raw: string, words: { country?: string; city?: string; region?: string; remote?: boolean }) {
  return { raw, country: words.country ?? null, city: words.city ?? null, region: words.region ?? null, remote: words.remote ?? false };
}

const CASES: Record<string, ReturnType<typeof place>[]> = {
  'EVAL-A': [
    place('Germany', { country: 'Germany' }),
    place('Berlin, Germany', { city: 'Berlin', country: 'Germany' }),
    place('Remote — EU', { region: 'EU', remote: true }),
    place('Narnia, Germany', { city: 'Narnia', country: 'Germany' }),
    place('Narnia', { city: 'Narnia' }),
    place('Springfield', { city: 'Springfield' }),
  ],
  'EVAL-B': [
    place('Worldwide', { region: 'Worldwide', remote: true }),
    place(' ', { country: 'Germany' }),
    place('Berlin', { city: 'Berlin' }),
  ],
};

type Location = {
  position: number;
  role: string;
  resolution: string;
  region_code: string | null;
  country_code: string | null;
  city_id: number | null;
  raw: string;
};

const vacancyOf: Record<string, string> = {};

before(async () => {
  onFetch((url) => (url.host.includes('greenhouse') ? Response.json({ jobs: [] }) : undefined));
  anthropicMock((prompt) => {
    const marker = Object.keys(CASES).find((key) => prompt.includes(key));
    return marker ? { places: CASES[marker] } : {};
  });
  const boardId = await createDisabledBoard();
  const rawJobs: Record<string, string> = {};
  for (const marker of Object.keys(CASES)) {
    rawJobs[marker] = await insertRawJob(boardId, marker, CASES[marker]!.map((item) => item.raw));
  }
  const GET = await cronRoute('api/cron/api-boards');
  const response = await GET(cronRequest());
  assert.equal(response.status, 200, await response.clone().text());
  for (const [marker, rawJobId] of Object.entries(rawJobs)) {
    const [row] = await query<{ vacancy_id: string | null }>(`SELECT vacancy_id FROM api_boards.raw_jobs WHERE id = $1`, [rawJobId]);
    assert.ok(row?.vacancy_id, `raw job ${marker} became a vacancy`);
    vacancyOf[marker] = row.vacancy_id;
  }
});

function locationsOf(vacancyId: string) {
  return query<Location>(
    `SELECT position, role, resolution, region_code, country_code, city_id::int AS city_id, raw
     FROM vacancy_locations WHERE vacancy_id = $1 ORDER BY position`,
    [vacancyId],
  );
}

describe('places of a vacancy resolved to the geo directory (issue #79)', () => {
  test('each place becomes a vacancy_locations row by the outcome of resolvePlaces', async () => {
    const office = { region_code: null, country_code: null, city_id: null };
    assert.deepEqual(await locationsOf(vacancyOf['EVAL-A']!), [
      { ...office, position: 0, role: 'office', resolution: 'resolved', country_code: 'DE', raw: 'Germany' },
      { ...office, position: 1, role: 'office', resolution: 'resolved', country_code: 'DE', city_id: BERLIN, raw: 'Berlin, Germany' },
      { ...office, position: 2, role: 'hiring', resolution: 'resolved', region_code: 'eu', raw: 'Remote — EU' },
      { ...office, position: 3, role: 'office', resolution: 'partial', country_code: 'DE', raw: 'Narnia, Germany' },
      { ...office, position: 4, role: 'office', resolution: 'not_found', raw: 'Narnia' },
      { ...office, position: 5, role: 'office', resolution: 'ambiguous', raw: 'Springfield' },
    ]);
  });

  test('vacancies.locations keeps raw places in order and the flag is off without "anywhere"', async () => {
    const [row] = await query<{ locations: string[]; is_remote_from_anywhere: boolean }>(
      `SELECT locations, is_remote_from_anywhere FROM vacancies WHERE id = $1`,
      [vacancyOf['EVAL-A']],
    );
    assert.deepEqual(row?.locations, CASES['EVAL-A']!.map((item) => item.raw));
    assert.equal(row?.is_remote_from_anywhere, false);
  });

  test('"anywhere" gives no row but the flag, an empty place is skipped, position is the index in places', async () => {
    const vacancyId = vacancyOf['EVAL-B']!;
    const [row] = await query<{ locations: string[]; is_remote_from_anywhere: boolean }>(
      `SELECT locations, is_remote_from_anywhere FROM vacancies WHERE id = $1`,
      [vacancyId],
    );
    assert.deepEqual(row, { locations: ['Worldwide', 'Berlin'], is_remote_from_anywhere: true });
    assert.deepEqual(
      (await locationsOf(vacancyId)).map(({ position, raw }) => `${position} ${raw}`),
      ['2 Berlin'],
    );
  });
});
