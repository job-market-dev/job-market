import { htmlToMarkdown, stripTags } from '../markdown/html-to-markdown.ts';

export function descriptionMarkdown(html: string): string {
  const blocks = html
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(
      /<h[1-6][^>]*>(.*?)<\/h[1-6]>/gisu,
      (_match, inner: string) => `\n\n## ${stripTags(inner).trim()}\n\n`,
    )
    .replaceAll(/<li[^>]*>\s*(?:<p(?:\s[^>]*)?>)?/giu, '\n- ')
    .replaceAll(/(?:<\/p>\s*)?<\/li>/giu, '')
    .replaceAll(
      /<\/?(?:p|div|ul|ol|section|article|table|tr)(?:\s[^>]*)?>/giu,
      '\n\n',
    );

  return htmlToMarkdown(blocks)
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim();
}
