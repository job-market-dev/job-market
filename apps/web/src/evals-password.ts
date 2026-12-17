import { timingSafeEqual } from 'node:crypto';

function sameText(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hasEvalsPassword(
  authorization: string | null,
  password: string | undefined,
): boolean {
  if (password === undefined || password === '' || authorization === null)
    return false;
  if (!authorization.startsWith('Basic ')) return false;
  const decoded = Buffer.from(
    authorization.slice('Basic '.length),
    'base64',
  ).toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator === -1) return false;
  return sameText(decoded.slice(separator + 1), password);
}
