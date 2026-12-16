import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { APP_ROUTES_DIR, FEATURES_DIR, ROOT } from './paths.ts';

type Section = {
  readonly heading: string;
  readonly lines: readonly string[];
};

type FeatureDoc = {
  readonly path: string;
  readonly codePaths: readonly string[];
};

const SECTION_HEADINGS = ['## Сценарий', '## Данные', '## Правила', '## Код'];
const ENTRY_FILES = new Set(['page.tsx', 'route.ts']);
const FENCE = /^(`{3,})/u;
const BACKTICKED = /`([^`]+)`/u;
const LINK = /\]\(([^)]+)\)/u;

function sectionsOf(text: string): readonly Section[] {
  const sections: { heading: string; lines: string[] }[] = [];
  let fence: string | undefined = undefined;
  for (const line of text.split('\n')) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch?.[1] !== undefined) {
      if (fence === undefined) fence = fenceMatch[1];
      else if (line.trim() === fence) fence = undefined;
    }
    if (fence === undefined && /^#{1,6} /u.test(line)) {
      sections.push({ heading: line.trim(), lines: [] });
    } else {
      sections.at(-1)?.lines.push(line);
    }
  }
  return sections;
}

function githubAnchor(heading: string): string {
  return heading
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N} _-]/gu, '')
    .replaceAll(' ', '-');
}

function checkHeadings(
  path: string,
  sections: readonly Section[],
  errors: string[],
): void {
  const headings = sections.map((section) => section.heading);
  const [title, ...rest] = headings;
  const expected = SECTION_HEADINGS.join(', ');
  if (
    title === undefined ||
    !/^# \S/u.test(title) ||
    rest.join('\n') !== SECTION_HEADINGS.join('\n')
  ) {
    errors.push(
      `${path}: заголовки должны быть «# <Название>», затем ровно ${expected} в этом порядке; сейчас: ${headings.join(', ')}`,
    );
  }
}

const MESSAGE =
  /^(\w+)\s*(-->>|->>|--\)|-\)|-->|->|--x|-x)[+-]?\s*(\w+)\s*:(.*)$/;

function withoutFrontmatter(lines: readonly string[]): readonly string[] {
  if (lines[0]?.trim() !== '---') return lines;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  return end === -1 ? lines : lines.slice(end + 1);
}

function checkScenario(
  path: string,
  lines: readonly string[],
  errors: string[],
): void {
  const start = lines.findIndex((line) => line.trim() === '```mermaid');
  const firstLine = withoutFrontmatter(lines.slice(start + 1))
    .find((line) => line.trim() !== '')
    ?.trim();
  if (start === -1 || firstLine !== 'sequenceDiagram') {
    errors.push(
      `${path}: в «Сценарии» нужен блок \`\`\`mermaid, который начинается с sequenceDiagram`,
    );
    return;
  }
  const end = lines.findIndex(
    (line, index) => index > start && line.trim() === '```',
  );
  const messages = lines
    .slice(start + 1, end)
    .map((line) => MESSAGE.exec(line.trim()))
    .filter((match) => match !== null)
    .map(([, from = '', arrow = '', to = '', text = '']) => ({
      from,
      arrow,
      to,
      text,
    }));
  messages.forEach((call, index) => {
    if (call.arrow !== '->>' || call.from === call.to) return;
    const answered = messages
      .slice(index + 1)
      .some(
        (reply) =>
          reply.arrow === '-->>' &&
          reply.from === call.to &&
          reply.to === call.from,
      );
    if (!answered) {
      errors.push(
        `${path}: в «Сценарии» на вызов ${call.from}->>${call.to} «${call.text.trim()}» нет ответа ${call.to}-->>${call.from}`,
      );
    }
  });
}

const DATA_ACCESS: ReadonlySet<string> = new Set([
  'читает',
  'пишет',
  'читает, пишет',
]);

const NO_TABLES = 'Таблиц не трогает.';

function checkData(
  path: string,
  lines: readonly string[],
  tableNames: ReadonlySet<string>,
  errors: string[],
): void {
  const rows = lines.filter((line) => line.trim().startsWith('|')).slice(2);
  if (rows.length === 0) {
    if (!lines.some((line) => line.trim() === NO_TABLES)) {
      errors.push(
        `${path}: в «Данных» нет таблицы и нет строки «${NO_TABLES}»`,
      );
    }
    return;
  }
  for (const row of rows) {
    const firstCell = row.split('|')[1] ?? '';
    const name = BACKTICKED.exec(firstCell)?.[1];
    if (name === undefined || !tableNames.has(name)) {
      errors.push(
        `${path}: в «Данных» таблица ${name ?? firstCell.trim()} не из схемы базы (имена — как в database.md)`,
      );
      continue;
    }
    const link = LINK.exec(firstCell)?.[1];
    const expectedLink = `../database.md#${githubAnchor(name)}`;
    if (link !== expectedLink) {
      errors.push(`${path}: ссылка на ${name} должна быть ${expectedLink}`);
    }
    const access = (row.split('|')[2] ?? '').trim();
    if (!DATA_ACCESS.has(access)) {
      errors.push(
        `${path}: в «Данных» у ${name} «Как» — ${[...DATA_ACCESS].join(' / ')}, а не «${access}»`,
      );
    }
  }
}

function codePathsOf(
  path: string,
  lines: readonly string[],
  errors: string[],
): readonly string[] {
  const items = lines.filter((line) => line.startsWith('- '));
  if (items.length === 0) errors.push(`${path}: в «Коде» нет списка файлов`);
  return items.flatMap((item) => {
    const codePath = /^- `([^`]+)`/u.exec(item)?.[1];
    if (codePath === undefined) {
      errors.push(
        `${path}: пункт «Кода» не начинается с пути в обратных кавычках: ${item}`,
      );
      return [];
    }
    if (!existsSync(join(ROOT, codePath))) {
      errors.push(`${path}: в «Коде» путь ${codePath}, которого нет`);
    }
    return [codePath.replace(/\/$/u, '')];
  });
}

function featureDoc(
  path: string,
  tableNames: ReadonlySet<string>,
  errors: string[],
): FeatureDoc {
  const sections = sectionsOf(readFileSync(join(ROOT, path), 'utf8'));
  checkHeadings(path, sections, errors);
  const linesOf = (heading: string): readonly string[] =>
    sections.find((section) => section.heading === heading)?.lines ?? [];
  checkScenario(path, linesOf('## Сценарий'), errors);
  checkData(path, linesOf('## Данные'), tableNames, errors);
  return { path, codePaths: codePathsOf(path, linesOf('## Код'), errors) };
}

function entryFiles(): readonly string[] {
  return readdirSync(join(ROOT, APP_ROUTES_DIR), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((file) => ENTRY_FILES.has(file.split('/').at(-1) ?? ''))
    .map((file) => `${APP_ROUTES_DIR}/${file}`)
    .toSorted();
}

function checkCoverage(
  features: readonly FeatureDoc[],
  errors: string[],
): void {
  for (const file of entryFiles()) {
    const owners = features.filter((feature) =>
      feature.codePaths.some(
        (codePath) => file === codePath || file.startsWith(`${codePath}/`),
      ),
    );
    if (owners.length !== 1) {
      const where =
        owners.length === 0
          ? 'ни в одной фиче'
          : `в нескольких фичах: ${owners.map((owner) => owner.path).join(', ')}`;
      errors.push(
        `${file}: должен быть в «Коде» ровно одной фичи, а он ${where}`,
      );
    }
  }
}

export function checkFeatureDocs(
  tableNames: ReadonlySet<string>,
): readonly string[] {
  const errors: string[] = [];
  const dir = join(ROOT, FEATURES_DIR);
  const paths = existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith('.md'))
        .toSorted()
        .map((file) => `${FEATURES_DIR}/${file}`)
    : [];
  const features = paths.map((path) => featureDoc(path, tableNames, errors));
  checkCoverage(features, errors);
  return errors;
}
