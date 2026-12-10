import { decodeHTML } from 'entities';
import TurndownService from 'turndown';

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
});

export function escapedHtmlToMarkdown(escapedHtml: string): string {
  return turndown.turndown(decodeHTML(escapedHtml));
}
