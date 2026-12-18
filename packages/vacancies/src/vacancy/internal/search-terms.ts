export type SearchTermsKind = 'text' | 'query';

const KEPT_AS_IS =
  /(\b[a-z][a-z\d+.-]*:\/\/\S+|\bwww\.\S+|[^\s@"]+@[^\s@"]+)/giu;

const TRAILING_SIGNS = /(?<=\p{L})(\++|#)(?![\p{L}\p{N}])/gu;

const LEADING_DOT = /(?<![\p{L}\p{N}.])\.(?=\p{L})/gu;

const JOINED = /[\p{L}\p{N}]+(?:[./][\p{L}\p{N}]+)+/gu;

const SEPARATOR_NOT_BETWEEN_LETTERS = /(?<!\p{L})[./]|[./](?!\p{L})/u;

const SEPARATORS = /[./]/u;

function spelledSigns(text: string): string {
  return text
    .replaceAll(TRAILING_SIGNS, (signs) =>
      signs === '#' ? 'sharp' : 'plus'.repeat(signs.length),
    )
    .replaceAll(LEADING_DOT, 'dot');
}

function withParts(text: string): string {
  return text.replaceAll(JOINED, (word) =>
    SEPARATOR_NOT_BETWEEN_LETTERS.test(word)
      ? word
      : `${word} ${word.split(SEPARATORS).join(' ')}`,
  );
}

function outsideKept(text: string, rewrite: (text: string) => string): string {
  return text
    .split(KEPT_AS_IS)
    .map((part, index) => (index % 2 === 1 ? part : rewrite(part)))
    .join('');
}

const textTerms = (text: string): string => withParts(spelledSigns(text));

export function searchTerms(text: string, kind: SearchTermsKind): string {
  if (kind === 'text') return outsideKept(text, textTerms);
  return text
    .split('"')
    .map((part, index) =>
      outsideKept(part, index % 2 === 1 ? textTerms : spelledSigns),
    )
    .join('"');
}
