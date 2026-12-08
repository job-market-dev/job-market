import { descriptionMarkdown } from '../job-board/description-markdown.ts';
import { decodeEntities } from '../markdown/html-to-markdown.ts';
import type { GreenhouseJob } from './greenhouse-boards.ts';

export function jobContent(job: GreenhouseJob): string {
  const lines = [`# ${job.title.replaceAll(/\s+/gu, ' ').trim()}`];
  if (job.location !== null) lines.push(`Локация: ${job.location}`);
  if (job.departments.length > 0)
    lines.push(`Отделы: ${job.departments.join(', ')}`);
  const description = descriptionMarkdown(decodeEntities(job.content));
  return description === ''
    ? lines.join('\n')
    : `${lines.join('\n')}\n\n${description}`;
}
