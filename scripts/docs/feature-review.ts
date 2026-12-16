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

export type Verdict = {
  readonly id: string;
  readonly verdict: 'верно' | 'неверно';
  readonly evidence: readonly string[];
  readonly note?: string;
};

export type Problem = {
  readonly item: ReviewItem;
  readonly message: string;
};

const SCENARIO_STEP = /^(alt|else|opt|loop|par|and|critical|break|Note)\b/u;
const EVIDENCE = /^([^:]+):(\d+)(?:-(\d+))?$/u;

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

export function evidenceError(
  root: string,
  evidence: string,
): string | undefined {
  const match = EVIDENCE.exec(evidence);
  const [, path = '', from = '0', to = from] = match ?? [];
  if (match === null) return `ссылка «${evidence}» не в форме путь:строка`;
  if (path.startsWith('docs/')) {
    return `ссылка ${evidence} ведёт в документацию, а не в код`;
  }
  if (!existsSync(join(root, path))) return `файла ${path} нет`;
  const length = readFileSync(join(root, path), 'utf8').split('\n').length;
  if (Number(from) < 1 || Number(to) < Number(from) || Number(to) > length) {
    return `в ${path} нет строк ${from}–${to}, в файле ${length}`;
  }
  return undefined;
}

export function problemsOf(
  root: string,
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
      .map((evidence) => evidenceError(root, evidence))
      .filter((error) => error !== undefined)
      .map((error) => ({ item, message: `«верно», но ${error}` }));
  });
}
