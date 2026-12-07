import { createHash } from 'node:crypto';

const CROSS_PROMO_LINE =
  /^[\s*_]*(?:больше|ещ[её]|more)\s.*https:\/\/t\.me\/\w+\/?\s*$/iu;

export function contentHash(content: string): string {
  const normalized = content
    .split('\n')
    .filter((line) => !CROSS_PROMO_LINE.test(line))
    .join('\n')
    .replaceAll(/\s+/gu, ' ')
    .trim();
  return createHash('sha256').update(normalized).digest('hex');
}
