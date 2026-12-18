import type { TitlePart } from '../types.ts';

const WORD =
  /(?:(?<![\p{L}\p{N}.])\.)?[\p{L}\p{N}]+(?:[./][\p{L}\p{N}]+)*(?:(?<=\p{L})(?:\++|#)(?![\p{L}\p{N}]))?/gu;

const WORD_SEPARATED = new RegExp(`(${WORD.source})`, 'u');

export function titleWordsOf(title: string): readonly string[] {
  return title.match(WORD) ?? [];
}

export function titlePartsOf(
  title: string,
  matched: ReadonlySet<string>,
): readonly TitlePart[] {
  const parts: TitlePart[] = [];
  for (const [index, text] of title.split(WORD_SEPARATED).entries()) {
    const match = index % 2 === 1 && matched.has(text);
    const last = parts.at(-1);
    if (text === '') continue;
    if (last === undefined || last.match || match) parts.push({ text, match });
    else parts.splice(-1, 1, { text: last.text + text, match: false });
  }
  return parts;
}
