import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { type Answer, pendingIds, type ReviewItem } from './feature-review.ts';

const { values } = parseArgs({
  options: {
    items: { type: 'string' },
    answer: { type: 'string' },
  },
});

if (values.items === undefined || values.answer === undefined) {
  throw new Error('нужны --items <review-items.json> и --answer <ответ модели>');
}

const checklist = JSON.parse(readFileSync(values.items, 'utf8')) as readonly {
  readonly items: readonly ReviewItem[];
}[];
const answer = JSON.parse(readFileSync(values.answer, 'utf8')) as Answer;
console.log(
  pendingIds(
    checklist.flatMap((feature) => feature.items),
    answer.items ?? [],
  ).join('\n'),
);
