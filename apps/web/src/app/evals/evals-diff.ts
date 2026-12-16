import { html } from 'diff2html';

import type { FilePatch } from './evals-trial.ts';

export function diffHtml(patches: readonly FilePatch[]): string {
  const text = patches.map((patch) => patch.patch).join('\n');
  if (text.trim() === '') return '';
  return html(text, {
    outputFormat: 'side-by-side',
    drawFileList: true,
    matching: 'lines',
  });
}
