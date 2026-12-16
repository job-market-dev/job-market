import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import DOMPurify from 'dompurify';

import { ROOT } from './paths.ts';

const DOCS_DIR = 'docs';

type Diagram = {
  readonly path: string;
  readonly line: number;
  readonly source: string;
};

function diagramsOf(path: string): readonly Diagram[] {
  const lines = readFileSync(join(ROOT, path), 'utf8').split('\n');
  const diagrams: Diagram[] = [];
  let start: number | undefined = undefined;
  let example = false;
  lines.forEach((line, index) => {
    if (start === undefined && /^````/u.test(line.trim())) example = !example;
    if (example) return;
    if (start === undefined && line.trim() === '```mermaid') start = index;
    else if (start !== undefined && line.trim() === '```') {
      diagrams.push({
        path,
        line: start + 1,
        source: lines.slice(start + 1, index).join('\n'),
      });
      start = undefined;
    }
  });
  return diagrams;
}

export async function checkMermaid(): Promise<readonly string[]> {
  Object.assign(DOMPurify, {
    addHook: () => undefined,
    removeHook: () => undefined,
    removeHooks: () => undefined,
    sanitize: (dirty: string) => dirty,
  });
  const { default: mermaid } = await import('mermaid');
  const paths = readdirSync(join(ROOT, DOCS_DIR), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((file) => file.endsWith('.md'))
    .map((file) => `${DOCS_DIR}/${file}`)
    .toSorted();
  const errors: string[] = [];
  for (const diagram of paths.flatMap(diagramsOf)) {
    try {
      await mermaid.parse(diagram.source);
    } catch (error) {
      const reason = (error instanceof Error ? error.message : String(error))
        .split('\n')
        .slice(0, 3)
        .join(' ');
      errors.push(
        `${diagram.path}:${diagram.line}: схема Mermaid не разбирается: ${reason}`,
      );
    }
  }
  return errors;
}
