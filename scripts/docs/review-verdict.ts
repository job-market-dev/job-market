import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  type Answer,
  changedLinesOf,
  type Finding,
  type FindingLevel,
  findingsOf,
  type ReviewItem,
  UNVERIFIED,
} from './feature-review.ts';
import { ROOT } from './paths.ts';

const COMMENT_MARKER = '<!-- docs-review -->';

const { values } = parseArgs({
  options: {
    items: { type: 'string' },
    answers: { type: 'string' },
    base: { type: 'string', default: 'origin/main' },
    comment: { type: 'string' },
  },
});

if (values.items === undefined || values.answers === undefined) {
  throw new Error(
    'нужны --items <review-items.json> и --answers <папка с ответами модели>',
  );
}

const checklist = JSON.parse(readFileSync(values.items, 'utf8')) as readonly {
  readonly page: string;
  readonly items: readonly ReviewItem[];
}[];
const items = checklist.flatMap((feature) => feature.items);
const answersDir = values.answers;
const answers = readdirSync(answersDir)
  .filter((name) => name.endsWith('.json'))
  .toSorted()
  .map((name) => JSON.parse(readFileSync(join(answersDir, name), 'utf8')) as Answer);
const diff = execFileSync(
  'git',
  ['diff', '--unified=0', '--no-color', `${values.base}...HEAD`],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);
const findings = findingsOf(ROOT, items, answers, changedLinesOf(diff));

const byLevel = (level: FindingLevel): readonly Finding[] =>
  findings.filter((finding) => finding.level === level);
const blocking = byLevel('blocking');

for (const finding of findings) {
  const command = finding.level === 'blocking' ? 'error' : 'warning';
  console.log(
    `::${command} file=${finding.page},line=${finding.line},title=Docs review::${finding.message.replaceAll('\n', ' ')}`,
  );
}

function lineOf(finding: Finding): string {
  return `- \`${finding.label}\` — ${finding.message.replaceAll('\n', ' ')}`;
}

function unverifiedLines(list: readonly Finding[]): readonly string[] {
  const pages = [...new Set(list.map((finding) => finding.page))];
  return pages.map((page) => {
    const lines = list
      .filter((finding) => finding.page === page)
      .map((finding) => finding.line);
    return `- \`${page}\` — модель не проверила пункты (${lines.length}) в строках ${lines.join(', ')}`;
  });
}

const section = (title: string, list: readonly Finding[]): readonly string[] =>
  list.length === 0
    ? []
    : [
        '',
        `### ${title}`,
        '',
        ...unverifiedLines(list.filter((finding) => finding.message === UNVERIFIED)),
        ...list.filter((finding) => finding.message !== UNVERIFIED).map(lineOf),
      ];

const runUrl =
  process.env['GITHUB_RUN_ID'] === undefined
    ? undefined
    : `${process.env['GITHUB_SERVER_URL'] ?? 'https://github.com'}/${process.env['GITHUB_REPOSITORY'] ?? ''}/actions/runs/${process.env['GITHUB_RUN_ID']}`;

const report = [
  blocking.length > 0
    ? `## ❌ Docs review: ${blocking.length} расхождений из-за этого PR`
    : '## ✅ Docs review: PR не ломает документацию',
  '',
  `Проверено пунктов: ${items.length} на страницах ${checklist.map((feature) => `\`${feature.page}\``).join(', ')}.`,
  ...section('Блокирует — PR разошёлся со страницей', blocking),
  ...section(
    'Старый долг — расхождение было в main до этого PR, не блокирует',
    byLevel('debt'),
  ),
  ...section('Предупреждения — ссылки модели, которые не нашлись в коде', byLevel('warning')),
  ...(runUrl === undefined ? [] : ['', `<sub>[Запуск проверки](${runUrl})</sub>`]),
].join('\n');

console.log(report);
if (process.env['GITHUB_STEP_SUMMARY'] !== undefined) {
  appendFileSync(process.env['GITHUB_STEP_SUMMARY'], `${report}\n`);
}
const COMMENT_LIMIT = 60_000;

if (values.comment !== undefined) {
  const body =
    report.length > COMMENT_LIMIT
      ? `${report.slice(0, COMMENT_LIMIT)}\n\n… список обрезан, полный — в запуске проверки.`
      : report;
  writeFileSync(values.comment, `${COMMENT_MARKER}\n${body}\n`);
}
const BLOCKING_EXIT_CODE = 2;

if (blocking.length > 0) process.exitCode = BLOCKING_EXIT_CODE;
