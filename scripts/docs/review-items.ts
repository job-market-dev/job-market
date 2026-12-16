import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { MESSAGE } from './feature-docs.ts';
import { ROOT } from './paths.ts';

export type ReviewItem = {
  readonly id: string;
  readonly page: string;
  readonly line: number;
  readonly section: string;
  readonly text: string;
};

type AffectedFeature = {
  readonly page: string;
  readonly changed: readonly string[];
  readonly files: readonly string[];
};

const SCENARIO_STEP = /^(alt|else|opt|loop|par|and|critical|break|Note)\b/u;

function isItem(section: string, line: string, inDiagram: boolean): boolean {
  const text = line.trim();
  if (text === '') return false;
  if (section === '') return !text.startsWith('#');
  if (section === '## Сценарий') {
    return inDiagram && (MESSAGE.test(text) || SCENARIO_STEP.test(text));
  }
  if (section === '## Данные') {
    return (
      (text.startsWith('|') && !/^\|\s*(Таблица|-{3})/u.test(text)) ||
      !text.startsWith('|')
    );
  }
  return line.startsWith('- ');
}

export function reviewItemsOf(page: string): readonly ReviewItem[] {
  const lines = readFileSync(join(ROOT, page), 'utf8').split('\n');
  const items: ReviewItem[] = [];
  let section = '';
  let inDiagram = false;
  lines.forEach((line, index) => {
    if (line.trim() === '```mermaid') inDiagram = true;
    else if (inDiagram && line.trim() === '```') inDiagram = false;
    else if (!inDiagram && /^#{1,6} /u.test(line)) {
      section = line.startsWith('# ') ? '' : line.trim();
    } else if (isItem(section, line, inDiagram)) {
      items.push({
        id: `${page}:${index + 1}`,
        page,
        line: index + 1,
        section: section === '' ? 'описание' : section.slice(3),
        text: line.trim(),
      });
    }
  });
  return items;
}

const { values } = parseArgs({
  options: {
    affected: { type: 'string' },
    out: { type: 'string' },
  },
});

if (values.affected !== undefined && values.out !== undefined) {
  const affected = JSON.parse(
    readFileSync(values.affected, 'utf8'),
  ) as readonly AffectedFeature[];
  const checklist = affected.map((feature) => ({
    ...feature,
    items: reviewItemsOf(feature.page),
  }));
  writeFileSync(values.out, `${JSON.stringify(checklist, undefined, 2)}\n`);
  console.log(
    checklist
      .map((feature) => `${feature.page}: пунктов ${feature.items.length}`)
      .join('\n'),
  );
}
