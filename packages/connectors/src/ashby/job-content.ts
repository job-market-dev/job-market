import { descriptionMarkdown } from '../job-board/description-markdown.ts';
import type { AshbyJob } from './ashby-boards.ts';

const WORKPLACE: Readonly<Record<string, string>> = {
  Remote: 'удалённо',
  Hybrid: 'гибрид',
  OnSite: 'офис',
};

const EMPLOYMENT: Readonly<Record<string, string>> = {
  FullTime: 'полная',
  PartTime: 'частичная',
  Contract: 'контракт',
  Intern: 'стажировка',
  Temporary: 'временная',
};

const translated = (
  table: Readonly<Record<string, string>>,
  value: string,
): string => table[value] ?? value;

export function jobContent(job: AshbyJob): string {
  const lines = [`# ${job.title.replaceAll(/\s+/gu, ' ').trim()}`];

  const locations = [job.location, ...job.secondaryLocations].filter(
    (item) => item !== null,
  );
  if (locations.length > 0) lines.push(`Локация: ${locations.join('; ')}`);
  if (job.workplaceType !== null) {
    lines.push(`Формат работы: ${translated(WORKPLACE, job.workplaceType)}`);
  }
  if (job.employmentType !== null) {
    lines.push(`Занятость: ${translated(EMPLOYMENT, job.employmentType)}`);
  }
  const division = [
    ...new Set([job.department, job.team].filter((item) => item !== null)),
  ];
  if (division.length > 0) lines.push(`Отдел: ${division.join(' / ')}`);
  if (job.compensation !== null) lines.push(`Зарплата: ${job.compensation}`);

  const description = descriptionMarkdown(job.descriptionHtml);
  return description === ''
    ? lines.join('\n')
    : `${lines.join('\n')}\n\n${description}`;
}
