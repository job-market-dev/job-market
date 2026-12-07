import type { CompanyKeyKind } from '@job-market/db/values';
import { getDomain } from 'tldts';

export type CompanyKey = {
  readonly kind: CompanyKeyKind;
  readonly value: string;
};

const LEGAL_FORMS = [
  'ооо',
  'оао',
  'зао',
  'пао',
  'ао',
  'ип',
  'llc',
  'inc',
  'ltd',
  'gmbh',
  'corp',
  'plc',
  'co',
].join('|');
const LEADING_FORM = new RegExp(`^(?:${LEGAL_FORMS})(?=[\\s\\p{P}]|$)`, 'u');
const TRAILING_FORM = new RegExp(`(?<=^|[\\s\\p{P}])(?:${LEGAL_FORMS})$`, 'u');
const QUOTES = /[«»"'„“”`]/gu;
const EDGE_PUNCTUATION = /^[\s\p{P}]+|[\s\p{P}]+$/gu;

export function normalizeName(company: string): string | null {
  let name = company
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replaceAll(QUOTES, '')
    .replaceAll(/\s+/gu, ' ');
  for (;;) {
    const next = name
      .replaceAll(EDGE_PUNCTUATION, '')
      .replace(LEADING_FORM, '')
      .replace(TRAILING_FORM, '')
      .replaceAll(EDGE_PUNCTUATION, '');
    if (next === name) break;
    name = next;
  }
  return name === '' ? null : name;
}

export const NOT_COMPANY_HOSTS: readonly string[] = [
  'hh.ru',
  't.me',
  'telegram.me',
  'forms.gle',
  'docs.google.com',
  'notion.site',
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'career.habr.com',
  'getmatch.ru',
];

const LINKEDIN_COMPANY = /^\/company\/([^/]+)/iu;
const SCHEME = /^[a-z][a-z\d+.-]*:\/\//iu;

function parseUrl(url: string): URL | null {
  return URL.parse(SCHEME.test(url) ? url : `https://${url}`);
}

function isUnder(host: string, parent: string): boolean {
  return host === parent || host.endsWith(`.${parent}`);
}

export function keyOfUrl(url: string): CompanyKey | null {
  const parsed = parseUrl(url.trim());
  if (
    parsed === null ||
    (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
  ) {
    return null;
  }
  const host = parsed.hostname;
  if (isUnder(host, 'linkedin.com')) {
    const slug = LINKEDIN_COMPANY.exec(parsed.pathname)?.[1];
    return slug === undefined
      ? null
      : { kind: 'linkedin', value: `company/${slug.toLowerCase()}` };
  }
  if (NOT_COMPANY_HOSTS.some((parent) => isUnder(host, parent))) return null;
  const domain = getDomain(host);
  return domain === null ? null : { kind: 'domain', value: domain };
}

export function keysOf(
  company: string | null,
  companyUrl: string | null,
): CompanyKey[] {
  const keys: CompanyKey[] = [];
  const urlKey = companyUrl === null ? null : keyOfUrl(companyUrl);
  if (urlKey !== null) keys.push(urlKey);
  const name = company === null ? null : normalizeName(company);
  if (name !== null) keys.push({ kind: 'name', value: name });
  return keys;
}
