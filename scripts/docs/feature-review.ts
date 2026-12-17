import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MESSAGE } from './feature-docs.ts';

export type ReviewItem = {
  readonly id: string;
  readonly page: string;
  readonly line: number;
  readonly section: string;
  readonly text: string;
};

export type AffectedFeature = {
  readonly page: string;
  readonly changed: readonly string[];
  readonly files: readonly string[];
};

export type Evidence = {
  readonly file: string;
  readonly quote: string;
};

export type Verdict = {
  readonly id: string;
  readonly verdict: 'верно' | 'неверно';
  readonly evidence: readonly Evidence[];
  readonly note?: string;
};

type Missing = {
  readonly page: string;
  readonly note: string;
  readonly evidence: readonly Evidence[];
};

export type Answer = {
  readonly items?: readonly Verdict[];
  readonly missing?: readonly Missing[];
};

export type ChangedLines = ReadonlyMap<string, ReadonlySet<number>>;

export type FindingLevel = 'blocking' | 'debt' | 'warning';

export type Finding = {
  readonly level: FindingLevel;
  readonly page: string;
  readonly line: number;
  readonly label: string;
  readonly message: string;
};

type Located = {
  readonly file: string;
  readonly from: number;
  readonly to: number;
};

export const UNVERIFIED = 'модель не проверила пункт';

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

export function reviewItemsOf(
  page: string,
  text: string,
): readonly ReviewItem[] {
  const items: ReviewItem[] = [];
  let section = '';
  let inDiagram = false;
  text.split('\n').forEach((line, index) => {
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

function normalized(line: string): string {
  return line.trim().replaceAll(/\s+/gu, ' ');
}

function trimmedQuote(quote: string): readonly string[] {
  const lines = quote.split('\n').map(normalized);
  const first = lines.findIndex((line) => line !== '');
  if (first === -1) return [];
  const last = lines.findLastIndex((line) => line !== '');
  return lines.slice(first, last + 1);
}

function matchesAt(
  lines: readonly string[],
  wanted: readonly string[],
  start: number,
): boolean {
  return wanted.every((line, offset) => {
    const fileLine = lines[start + offset];
    if (fileLine === undefined) return false;
    return line === '' ? fileLine === '' : fileLine.includes(line);
  });
}

export function locateQuote(
  root: string,
  evidence: Evidence,
): readonly Located[] | string {
  const { file, quote } = evidence;
  if (file.startsWith('docs/')) {
    return `цитата из ${file} — это документация, а не код`;
  }
  if (!existsSync(join(root, file))) return `файла ${file} нет`;
  const wanted = trimmedQuote(quote);
  if (wanted.length === 0) return `пустая цитата из ${file}`;
  const lines = readFileSync(join(root, file), 'utf8')
    .split('\n')
    .map(normalized);
  const places = lines.flatMap((_, index) =>
    matchesAt(lines, wanted, index)
      ? [{ file, from: index + 1, to: index + wanted.length }]
      : [],
  );
  if (places.length === 0) return `в ${file} нет цитаты «${wanted[0] ?? ''}»`;
  return places;
}

export function changedLinesOf(diff: string): ChangedLines {
  const changed = new Map<string, Set<number>>();
  let lines: Set<number> | undefined;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4);
      lines = path === '/dev/null' ? undefined : new Set<number>();
      if (lines !== undefined) changed.set(path.replace(/^b\//u, ''), lines);
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u.exec(line);
    if (hunk === null || lines === undefined) continue;
    const from = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (count === 0) {
      lines.add(from);
      lines.add(from + 1);
    }
    for (let number = from; number < from + count; number++) lines.add(number);
  }
  return changed;
}

function touches(changed: ChangedLines, place: Located): boolean {
  const lines = changed.get(place.file);
  if (lines === undefined) return false;
  for (let line = place.from; line <= place.to; line++) {
    if (lines.has(line)) return true;
  }
  return false;
}

function refOf(place: Located): string {
  return place.from === place.to
    ? `${place.file}:${place.from}`
    : `${place.file}:${place.from}-${place.to}`;
}

function locateAll(
  root: string,
  evidence: readonly Evidence[],
): { readonly places: readonly Located[]; readonly errors: readonly string[] } {
  const results = evidence.map((quote) => locateQuote(root, quote));
  return {
    places: results.flatMap((result) =>
      typeof result === 'string' ? [] : result,
    ),
    errors: results.filter((result) => typeof result === 'string'),
  };
}

function touchesAny(
  changed: ChangedLines,
  places: readonly Located[],
): boolean {
  return places.some((place) => touches(changed, place));
}

function refsSuffix(
  places: readonly Located[],
  errors: readonly string[],
): string {
  const refs = [...places.map(refOf), ...errors].join(', ');
  return refs === '' ? '' : ` (${refs})`;
}

export function pendingIds(
  items: readonly ReviewItem[],
  verdicts: readonly Verdict[],
): readonly string[] {
  const answered = new Set(verdicts.map((verdict) => verdict.id));
  return items.filter((item) => !answered.has(item.id)).map((item) => item.id);
}

function itemFindings(
  root: string,
  item: ReviewItem,
  verdict: Verdict | undefined,
  changed: ChangedLines,
): readonly Finding[] {
  const label = `${item.id} (${item.section})`;
  const finding = (level: FindingLevel, message: string): Finding => ({
    level,
    page: item.page,
    line: item.line,
    label,
    message,
  });
  if (verdict === undefined) {
    return [finding('blocking', UNVERIFIED)];
  }
  const { places, errors } = locateAll(root, verdict.evidence);
  if (verdict.verdict === 'неверно') {
    const fromPr =
      verdict.evidence.length === 0 ||
      (changed.get(item.page)?.has(item.line) ?? false) ||
      touchesAny(changed, places);
    return [
      finding(
        fromPr ? 'blocking' : 'debt',
        `неверно: ${verdict.note ?? 'без объяснения'}${refsSuffix(places, errors)}`,
      ),
    ];
  }
  if (verdict.evidence.length === 0) {
    return [finding('warning', '«верно» без цитаты кода')];
  }
  return errors.map((error) => finding('warning', `«верно», но ${error}`));
}

export function findingsOf(
  root: string,
  items: readonly ReviewItem[],
  answers: readonly Answer[],
  changed: ChangedLines,
): readonly Finding[] {
  const verdicts = answers.flatMap((answer) => answer.items ?? []);
  const fromItems = items.flatMap((item) =>
    itemFindings(
      root,
      item,
      verdicts.find((verdict) => verdict.id === item.id),
      changed,
    ),
  );
  const fromMissing = answers
    .flatMap((answer) => answer.missing ?? [])
    .map((gap): Finding => {
      const { places, errors } = locateAll(root, gap.evidence);
      return {
        level: touchesAny(changed, places) ? 'blocking' : 'debt',
        page: gap.page,
        line: 1,
        label: gap.page,
        message: `нет на странице: ${gap.note}${refsSuffix(places, errors)}`,
      };
    });
  return [...fromItems, ...fromMissing];
}
