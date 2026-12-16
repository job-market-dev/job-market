import { appendFileSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import {
  problemsOf,
  type ReviewItem,
  type Verdict,
} from './feature-review.ts';
import { ROOT } from './paths.ts';

type Missing = {
  readonly page: string;
  readonly note: string;
  readonly evidence: readonly string[];
};

const { values } = parseArgs({
  options: {
    items: { type: 'string' },
    verdict: { type: 'string' },
  },
});

if (values.items === undefined || values.verdict === undefined) {
  throw new Error('нужны --items <review-items.json> и --verdict <ответ модели>');
}

const checklist = JSON.parse(readFileSync(values.items, 'utf8')) as readonly {
  readonly items: readonly ReviewItem[];
}[];
const items = checklist.flatMap((feature) => feature.items);
const answer = JSON.parse(readFileSync(values.verdict, 'utf8')) as {
  readonly items?: readonly Verdict[];
  readonly missing?: readonly Missing[];
};
const verdicts = answer.items ?? [];
const missing = answer.missing ?? [];
const problems = problemsOf(ROOT, items, verdicts);
const unknown = verdicts.filter(
  (verdict) => !items.some((item) => item.id === verdict.id),
);

for (const { item, message } of problems) {
  console.log(
    `::error file=${item.page},line=${item.line},title=Docs review::${message.replaceAll('\n', ' ')}`,
  );
}

for (const gap of missing) {
  console.log(
    `::error file=${gap.page},line=1,title=Docs review::нет на странице: ${gap.note.replaceAll('\n', ' ')} (${gap.evidence.join(', ')})`,
  );
}

const failures = problems.length + missing.length + unknown.length;
const summary = [
  `### Docs review: пунктов ${items.length}, проблем ${failures}`,
  '',
  ...problems.map(
    ({ item, message }) => `- \`${item.id}\` (${item.section}) — ${message}`,
  ),
  ...missing.map(
    (gap) =>
      `- \`${gap.page}\` — нет на странице: ${gap.note} (${gap.evidence.join(', ')})`,
  ),
  ...unknown.map(
    (verdict) => `- вердикт для несуществующего пункта \`${verdict.id}\``,
  ),
].join('\n');
console.log(summary);
if (process.env['GITHUB_STEP_SUMMARY'] !== undefined) {
  appendFileSync(process.env['GITHUB_STEP_SUMMARY'], `${summary}\n`);
}
if (failures > 0) process.exitCode = 1;
