import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { Db, vacancies } from '@job-market/database';
import { inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { saveVacancy } from './index.ts';
import type { VacancyDraft } from './index.ts';

function onDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

function execute(text: string) {
  return onDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.execute(sql.raw(text));
    }),
  );
}

const saved: string[] = [];

before(async () => {
  await execute(`DELETE FROM currency_rates WHERE currency IN ('EUR', 'QQQ')`);
  await execute(
    `INSERT INTO currency_rates (date, currency, usd_rate) VALUES ('2001-01-01', 'EUR', 0.9), ('2002-01-01', 'EUR', 1.1), ('2999-01-01', 'EUR', 5)`,
  );
});

after(async () => {
  await execute(`DELETE FROM currency_rates WHERE currency = 'EUR' AND date IN ('2001-01-01', '2002-01-01', '2999-01-01')`);
  if (saved.length > 0) {
    await onDb(
      Effect.gen(function* () {
        const db = yield* Db;
        yield* db.delete(vacancies).where(inArray(vacancies.id, saved));
      }),
    );
  }
});

function draft(salary: VacancyDraft['fields']['salary'], index: number): VacancyDraft {
  return {
    source: 'api',
    sourceUrl: `https://careers.example.com/eval-salary-${index}-${Date.now()}`,
    sourceName: 'Eval board',
    postedAt: new Date('2026-12-01T10:00:00Z'),
    expiresAt: null,
    companyId: null,
    locations: ['Berlin, Germany'],
    salarySource: 'text',
    sourceDescription: 'Eval vacancy',
    fields: {
      title: `Eval engineer ${index}`,
      company: 'Eval company',
      companyUrl: null,
      hiringParty: 'employer',
      language: 'en',
      seniorities: ['senior'],
      experienceYearsMin: null,
      workplace: 'remote',
      workHours: ['full_time'],
      contractTypes: ['employee'],
      salary,
      equity: null,
      languages: [],
      relocation: null,
      visaSponsorship: null,
      apply: { urls: [], emails: [], directMessage: false },
      summary: 'Eval',
      responsibilities: [],
      requirements: [],
      benefits: [],
    },
  } as VacancyDraft;
}

async function monthUsd(salary: VacancyDraft['fields']['salary'], index: number) {
  const id = await onDb(saveVacancy(draft(salary, index)));
  saved.push(id as string);
  const [row] = await onDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db.execute(
        sql`SELECT salary_month_min_usd::float8 AS min, salary_month_max_usd::float8 AS max FROM vacancies WHERE id = ${id}`,
      );
    }),
  ).then((result) => (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { min: number | null; max: number | null }[]);
  assert.ok(row);
  return row;
}

function near(actual: number | null, expected: number) {
  assert.ok(actual !== null, `expected ${expected}, got null`);
  assert.ok(Math.abs(actual - expected) < 0.01 * Math.max(1, expected), `expected ${expected}, got ${actual}`);
}

describe('salary in USD per month (issue #81)', () => {
  const cases = [
    ['month', 1],
    ['hour', 173],
    ['day', 21],
    ['week', 4.33],
    ['year', 1 / 12],
  ] as const;
  cases.forEach(([period, factor], index) => {
    test(`${period}: amount × ${factor} × the latest rate on or before today`, async () => {
      const row = await monthUsd({ min: 1000, max: 2000, currency: 'EUR', period } as never, index);
      near(row.min, 1000 * factor * 1.1);
      near(row.max, 2000 * factor * 1.1);
    });
  });

  test('USD has rate 1 without a row in currency_rates', async () => {
    const row = await monthUsd({ min: 5000, max: 7000, currency: 'USD', period: 'month' } as never, 10);
    near(row.min, 5000);
    near(row.max, 7000);
  });

  test('a missing bound stays NULL', async () => {
    const row = await monthUsd({ min: null, max: 3000, currency: 'EUR', period: 'month' } as never, 11);
    assert.equal(row.min, null);
    near(row.max, 3300);
  });

  test('a currency without a rate gives NULL for both bounds', async () => {
    const row = await monthUsd({ min: 1000, max: 2000, currency: 'QQQ', period: 'month' } as never, 12);
    assert.equal(row.min, null);
    assert.equal(row.max, null);
  });
});
