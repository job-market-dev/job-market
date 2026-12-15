import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { Db } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

export type FetchHandler = (url: URL, init: { method: string; body: string | null }) => Response | Promise<Response> | undefined;

const handlers: FetchHandler[] = [];

export function onFetch(handler: FetchHandler): () => void {
  handlers.unshift(handler);
  return () => {
    const index = handlers.indexOf(handler);
    if (index >= 0) handlers.splice(index, 1);
  };
}

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = input instanceof Request ? input : new Request(input, init);
  const body = request.body ? await request.text() : null;
  const url = new URL(request.url);
  for (const handler of handlers) {
    const response = await handler(url, { method: request.method, body });
    if (response) return response;
  }
  return new Response(JSON.stringify({ error: `no eval mock for ${url.host}` }), { status: 503 });
};

export function query<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const db = yield* Db;
      const chunks = text.split(/\$(\d+)/);
      const parts = chunks.map((chunk, index) => (index % 2 === 0 ? sql.raw(chunk) : sql`${params[Number(chunk) - 1]}`));
      const result = yield* db.execute(sql.join(parts, sql.raw('')));
      return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
    }).pipe(Effect.provide(Db.layer)),
  );
}

type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  enum?: unknown[];
  const?: unknown;
  minimum?: number;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  definitions?: Record<string, JsonSchema>;
};

function resolve(schema: JsonSchema, root: JsonSchema): JsonSchema {
  if (!schema.$ref) return schema;
  const name = schema.$ref.split('/').pop() ?? '';
  return resolve((root.$defs ?? root.definitions ?? {})[name] ?? {}, root);
}

export function sampleOf(schema: JsonSchema, root: JsonSchema = schema, override?: unknown): unknown {
  const resolved = resolve(schema, root);
  const options = resolved.anyOf ?? resolved.oneOf;
  if (options) {
    if (override === null && options.some((option) => resolve(option, root).type === 'null')) return null;
    const nonNull = options.find((option) => resolve(option, root).type !== 'null');
    if (override === undefined && options.some((option) => resolve(option, root).type === 'null')) return null;
    return sampleOf(nonNull ?? {}, root, override);
  }
  const types = Array.isArray(resolved.type) ? resolved.type : [resolved.type];
  if (override === null && types.includes('null')) return null;
  if (override === undefined && types.includes('null')) return null;
  if (resolved.const !== undefined) return resolved.const;
  if (resolved.enum) return override !== undefined && resolved.enum.includes(override) ? override : resolved.enum[0];
  if (types.includes('object') || resolved.properties) {
    const value: Record<string, unknown> = {};
    const given = (override ?? {}) as Record<string, unknown>;
    for (const [key, property] of Object.entries(resolved.properties ?? {})) {
      value[key] = sampleOf(property, root, given[key]);
    }
    return value;
  }
  if (types.includes('array')) {
    return Array.isArray(override) ? override.map((item) => sampleOf(resolved.items ?? {}, root, item)) : [];
  }
  if (override !== undefined) return override;
  if (types.includes('string')) return 'eval';
  if (types.includes('integer') || types.includes('number')) return resolved.minimum ?? 0;
  if (types.includes('boolean')) return false;
  return null;
}

export function anthropicMock(answer: (prompt: string) => Record<string, unknown>): () => void {
  return onFetch((url, init) => {
    if (!url.pathname.endsWith('/messages') || init.body === null) return undefined;
    const body = JSON.parse(init.body) as {
      model: string;
      system?: unknown;
      messages: unknown;
      tools?: { name: string; input_schema: JsonSchema }[];
      output_format?: { schema: JsonSchema };
      output_config?: { format?: { schema: JsonSchema } };
    };
    const prompt = JSON.stringify([body.system, body.messages]);
    const overrides = { language: 'en', summary: 'Eval vacancy', ...answer(prompt) };
    const usage = { input_tokens: 10, output_tokens: 10 };
    const tool = body.tools?.[0];
    if (tool && !body.output_format && !body.output_config?.format) {
      return Response.json({
        id: `msg_${randomUUID()}`,
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [{ type: 'tool_use', id: `toolu_${randomUUID()}`, name: tool.name, input: sampleOf(tool.input_schema, tool.input_schema, overrides) }],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage,
      });
    }
    const schema = body.output_format?.schema ?? body.output_config?.format?.schema ?? {};
    return Response.json({
      id: `msg_${randomUUID()}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [{ type: 'text', text: JSON.stringify(sampleOf(schema, schema, overrides)) }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage,
    });
  });
}

export async function cronRoute(path: string): Promise<(request: Request) => Promise<Response>> {
  const module = (await import(join(import.meta.dirname, 'app', path, 'route.ts'))) as {
    GET: (request: Request) => Promise<Response>;
  };
  return module.GET;
}

export const cronRequest = () =>
  new Request('http://localhost/api/cron', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });

export async function createDisabledBoard(provider = 'greenhouse'): Promise<string> {
  const [company] = await query<{ id: string }>(`INSERT INTO companies (name) VALUES ('Eval company') RETURNING id`);
  assert.ok(company);
  const [board] = await query<{ id: string }>(
    `INSERT INTO api_boards.boards (provider, url, name, company_id, enabled) VALUES ($1, $2, 'Eval board', $3, false) RETURNING id`,
    [provider, `https://boards.greenhouse.io/eval-${randomUUID()}`, company.id],
  );
  assert.ok(board);
  return board.id;
}

export async function insertRawJob(boardId: string, marker: string, locations: string[]): Promise<string> {
  const [row] = await query<{ id: string }>(
    `INSERT INTO api_boards.raw_jobs (board_id, external_id, url, title, locations, content, published_at, raw, content_hash)
     VALUES ($1, $2, $3, $4, $5::text[], $6, now(), '{}'::jsonb, $7) RETURNING id`,
    [
      boardId,
      `eval-${randomUUID()}`,
      `https://careers.example.com/${randomUUID()}`,
      `Backend engineer ${marker}`,
      `{${locations.map((item) => JSON.stringify(item)).join(',')}}`,
      `We hire a backend engineer. Case ${marker}.`,
      randomUUID(),
    ],
  );
  assert.ok(row);
  return row.id;
}
