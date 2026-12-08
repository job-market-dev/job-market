export const MAX_SECTION_LENGTH = 8000;

const SECTION_HEADER = /^--- .+? по ссылке (\S+)$/gmu;

export function formatSection(
  label: string,
  url: string,
  body: string,
): string {
  const section = `--- ${label} по ссылке ${url}\n${body}`;
  return `\n\n${section.slice(0, MAX_SECTION_LENGTH)}`;
}

export function sectionUrls(text: string): ReadonlySet<string> {
  const urls = new Set<string>();
  for (const [, url] of text.matchAll(SECTION_HEADER))
    if (url !== undefined) urls.add(url);
  return urls;
}

export function stripSections(text: string): string {
  const first = new RegExp(SECTION_HEADER.source, 'mu').exec(text);
  return first === null ? text : text.slice(0, first.index).trimEnd();
}
