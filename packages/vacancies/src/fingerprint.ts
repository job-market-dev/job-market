import { createHash } from 'node:crypto';

function normalizedWords(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function vacancyFingerprint(vacancy: {
  readonly company: string | null;
  readonly title: string;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        normalizedWords(vacancy.company ?? ''),
        normalizedWords(vacancy.title),
      ]),
    )
    .digest('hex');
}
