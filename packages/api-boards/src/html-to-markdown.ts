import { decodeHTML } from 'entities';
import TurndownService from 'turndown';

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
});

export function htmlToMarkdown(html: string): string {
  return turndown.turndown(html);
}

export function escapedHtmlToMarkdown(escapedHtml: string): string {
  return htmlToMarkdown(decodeHTML(escapedHtml));
}
