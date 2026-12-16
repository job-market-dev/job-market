import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { ROOT } from './paths.ts';
import type { ReviewItem } from './review-items.ts';

type Verdict = {
  readonly id: string;
  readonly verdict: 'верно' | 'неверно';
  readonly evidence: readonly string[];
  readonly note?: string;
};

type Missing = {
  readonly page: string;
  readonly note: string;
  readonly evidence: readonly string[];
};

type Problem = {
  readonly item: ReviewItem;
  readonly message: string;
};

const EVIDENCE = /^([^:]+):(\d+)(?:-(\d+))?$/u;

function evidenceError(evidence: string): string | undefined {
  const match = EVIDENCE.exec(evidence);
  const [, path = '', from = '0', to = from] = match ?? [];
  if (match === null) return `ссылка «${evidence}» не в форме путь:строка`;
  if (path.startsWith('docs/')) {
    return `ссылка ${evidence} ведёт в документацию, а не в код`;
  }
  if (!existsSync(join(ROOT, path))) return `файла ${path} нет`;
  const length = readFileSync(join(ROOT, path), 'utf8').split('\n').length;
  if (Number(from) < 1 || Number(to) < Number(from) || Number(to) > length) {
    return `в ${path} нет строк ${from}–${to}, в файле ${length}`;
  }
  return undefined;
}

function problemsOf(
  items: readonly ReviewItem[],
  verdicts: readonly Verdict[],
): readonly Problem[] {
  return items.flatMap((item): Problem[] => {
    const found = verdicts.filter((verdict) => verdict.id === item.id);
    const [verdict] = found;
    if (verdict === undefined) {
      return [{ item, message: 'пункт не проверен: нет вердикта' }];
    }
    if (found.length > 1) {
      return [{ item, message: 'у пункта несколько вердиктов' }];
    }
    if (verdict.verdict === 'неверно') {
      return [
        {
          item,
          message: `неверно: ${verdict.note ?? 'без объяснения'} (${verdict.evidence.join(', ')})`,
        },
      ];
    }
    if (verdict.evidence.length === 0) {
      return [{ item, message: '«верно» без ссылки на код' }];
    }
    return verdict.evidence
      .map(evidenceError)
      .filter((error) => error !== undefined)
      .map((error) => ({ item, message: `«верно», но ${error}` }));
  });
}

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
const problems = problemsOf(items, verdicts);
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
