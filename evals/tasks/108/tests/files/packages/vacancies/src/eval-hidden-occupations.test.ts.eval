import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

function query<T>(text: string): Promise<T[]> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const db = yield* Db;
      const result = yield* db.execute(sql.raw(text));
      return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
    }).pipe(Effect.provide(Db.layer)),
  );
}

const TREE: Record<string, string> = {
  it: 'root',
  engineering: 'it',
  frontend: 'engineering',
  backend: 'engineering',
  fullstack: 'engineering',
  mobile: 'engineering',
  ai_engineer: 'engineering',
  devops: 'engineering',
  embedded: 'engineering',
  solutions_engineer: 'engineering',
  devrel: 'engineering',
  qa: 'it',
  data: 'it',
  data_analyst: 'data',
  data_engineer: 'data',
  ml_engineer: 'data',
  systems_analyst: 'it',
  security: 'it',
  it_operations: 'it',
  engineering_manager: 'it',
  product: 'root',
  product_manager: 'product',
  project_manager: 'product',
  design: 'root',
  product_designer: 'design',
  graphic_designer: 'design',
  motion_designer: 'design',
  gamedev: 'root',
  game_developer: 'gamedev',
  game_designer: 'gamedev',
  game_artist: 'gamedev',
  game_producer: 'gamedev',
  marketing: 'root',
  performance_marketing: 'marketing',
  seo: 'marketing',
  content_marketing: 'marketing',
  pr: 'marketing',
  media: 'root',
  editor: 'media',
  video: 'media',
  media_producer: 'media',
  sales: 'root',
  sales_manager: 'sales',
  business_development: 'sales',
  customer_success: 'sales',
  hr: 'root',
  recruiter: 'hr',
  hr_generalist: 'hr',
  business: 'root',
  executive: 'business',
  operations: 'business',
  finance: 'business',
};

type Node = { id: string; parent_id: string | null; name: string; description: string; archived_at: unknown };

describe('occupations tree (issue #78)', () => {
  test('the table holds the approved tree under root, nothing archived', async () => {
    const nodes = await query<Node>('SELECT id, parent_id, name, description, archived_at FROM occupations');
    const byId = new Map(nodes.map((node) => [node.id, node]));
    assert.equal(byId.get('root')?.parent_id, null);
    for (const [id, parent] of Object.entries(TREE)) {
      assert.equal(byId.get(id)?.parent_id, parent, `${id} → ${parent}`);
      assert.equal(byId.get(id)?.archived_at, null, `${id} is not archived`);
      assert.ok((byId.get(id)?.description ?? '').length > 20, `${id} has a description for the model`);
      assert.ok((byId.get(id)?.name ?? '').length > 0, `${id} has a name`);
    }
    assert.equal(nodes.length, Object.keys(TREE).length + 1);
  });

  test('vacancies.occupation_id references occupations with ON DELETE RESTRICT', async () => {
    const rows = await query<{ confdeltype: string }>(`
      SELECT c.confdeltype FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.conrelid = 'vacancies'::regclass AND c.confrelid = 'occupations'::regclass
        AND a.attname = 'occupation_id'`);
    assert.equal(rows.length, 1, 'one foreign key from vacancies.occupation_id to occupations');
    assert.equal(rows[0]?.confdeltype, 'r');
  });

  test('occupations.parent_id references occupations.id', async () => {
    const rows = await query<{ count: number }>(`
      SELECT count(*)::int AS count FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.conrelid = 'occupations'::regclass AND c.confrelid = 'occupations'::regclass
        AND a.attname = 'parent_id'`);
    assert.equal(rows[0]?.count, 1);
  });

  test('id must be a slug', async () => {
    const inserted = await query(
      "INSERT INTO occupations (id, parent_id, name, description) VALUES ('Bad-Slug', 'root', 'x', 'x')",
    ).then(
      () => true,
      () => false,
    );
    if (inserted) await query("DELETE FROM occupations WHERE id = 'Bad-Slug'");
    assert.equal(inserted, false, 'a non-slug id is rejected');
  });
});
