import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { parseJson } from './json.ts';
import { clip, compactTranscript } from './report/transcript.ts';

export const maxOutputChars = 200_000;

function readText(dir: string, name: string): string {
  const path = join(dir, name);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

export function trialRecord(dir: string): unknown {
  const result = parseJson(readText(dir, 'result.json'));
  if (result === undefined)
    throw new Error(`в ${dir} нет result.json: попытку нечего записать`);
  const files = existsSync(join(dir, 'files.json'))
    ? parseJson(readText(dir, 'files.json'))
    : [];
  return {
    result,
    files,
    log: compactTranscript(readText(dir, 'transcript.jsonl')),
    outputs: {
      prompt: clip(readText(dir, 'prompt.md'), maxOutputChars),
      tests: clip(readText(dir, 'tests.log'), maxOutputChars),
      checks: clip(readText(dir, 'checks.log'), maxOutputChars),
    },
  };
}

function main(): void {
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  if (values.out === undefined) throw new Error('нужен --out');
  writeFileSync(
    join(values.out, 'record.json'),
    JSON.stringify(trialRecord(values.out)),
  );
  console.log(`итог попытки собран: ${join(values.out, 'record.json')}`);
}

if (import.meta.main) main();
