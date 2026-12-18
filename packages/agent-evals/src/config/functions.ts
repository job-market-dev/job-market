import { SKILLS_DIR, STANDARD_TOOLS } from './constants.ts';
import type { AgentFile, EvalConfigSettings } from './schemas.ts';

export function filePathProblem(path: string): string | undefined {
  if (path.trim() === '') return 'Пустой путь файла';
  if (path.startsWith('/'))
    return `Путь ${path} — от корня репозитория, без / в начале`;
  if (path.includes('\\')) return `В пути ${path} обратный слеш`;
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..'))
    return `Путь ${path} с пустой частью, . или ..`;
  if (parts[0] === '.git') return `Путь ${path} внутри .git`;
  if (parts.at(-1) === 'CLAUDE.md')
    return 'CLAUDE.md отключает AGENTS.md, в рабочую копию его не кладём';
  return undefined;
}

export function skillNameProblem(skill: string): string | undefined {
  if (skill === '' || skill === '.' || skill === '..' || /[\\/]/u.test(skill))
    return `Имя skill «${skill}» — одно имя папки, без /, \\ и ..`;
  return undefined;
}

export function skillFilePath(skill: string): string {
  return `${SKILLS_DIR}/${skill}/SKILL.md`;
}

export function skillOf(path: string): string | undefined {
  const match = /^\.claude\/skills\/([^/]+)\//u.exec(path);
  return match?.[1];
}

export function isAgentsMd(path: string): boolean {
  return path === 'AGENTS.md' || path.endsWith('/AGENTS.md');
}

export type FileGroup = 'agents' | 'skills' | 'other';

export function fileGroupOf(path: string): FileGroup {
  if (isAgentsMd(path)) return 'agents';
  if (skillOf(path) !== undefined) return 'skills';
  return 'other';
}

function sourceLabel(source: EvalConfigSettings['agents_md_root']): string {
  if (source === 'main') return 'из main';
  if (source === 'base') return 'как было в задаче';
  return 'нет';
}

function fileLines(files: readonly AgentFile[]): string[] {
  return files
    .toSorted((a, b) => a.path.localeCompare(b.path))
    .flatMap((file) =>
      file.content === null
        ? [`## Файл ${file.path}: удалить`]
        : [`## Файл ${file.path}`, file.content],
    );
}

export function settingsText(settings: EvalConfigSettings): string {
  return [
    `Модель: ${settings.model}`,
    `Effort: ${settings.effort ?? 'не задан'}`,
    `Корневой AGENTS.md: ${sourceLabel(settings.agents_md_root)}`,
    `AGENTS.md пакетов: ${sourceLabel(settings.agents_md_packages)}`,
    `Skills: ${sourceLabel(settings.skills)}`,
    `Выключенные skills: ${settings.skills_disabled.toSorted().join(', ') || 'нет'}`,
    'Разрешённые инструменты:',
    ...settings.allowed_tools.toSorted().map((tool) => `  ${tool}`),
    'Запрещённые инструменты:',
    ...settings.disallowed_tools.toSorted().map((tool) => `  ${tool}`),
    '',
    '## Промпт исполнителя',
    settings.prompt,
    '',
    '## Добавка к системному промпту',
    settings.append_system_prompt ?? '(нет)',
    '',
    ...fileLines(settings.files),
    '',
  ].join('\n');
}

const BASH_TOOL = /^Bash\(([^:)]+):\*\)$/u;

export type ToolGroups = {
  readonly standard: readonly string[];
  readonly bash: readonly string[];
  readonly other: readonly string[];
};

export function toolGroupsOf(tools: readonly string[]): ToolGroups {
  const standard: string[] = [];
  const bash: string[] = [];
  const other: string[] = [];
  for (const tool of tools) {
    const command = BASH_TOOL.exec(tool)?.[1];
    if (command !== undefined) bash.push(command);
    else if ((STANDARD_TOOLS as readonly string[]).includes(tool))
      standard.push(tool);
    else other.push(tool);
  }
  return { standard, bash, other };
}

export function toolsOf(groups: ToolGroups): string[] {
  return [
    ...groups.standard,
    ...groups.bash.map((command) => `Bash(${command}:*)`),
    ...groups.other,
  ];
}

export function fileOverride(
  files: readonly AgentFile[],
  path: string,
): string | null | undefined {
  return files.find((file) => file.path === path)?.content;
}

export function withoutFileOverride(
  files: readonly AgentFile[],
  path: string,
): AgentFile[] {
  return files.filter((file) => file.path !== path);
}

export function withFileOverride(
  files: readonly AgentFile[],
  path: string,
  content: string | null,
): AgentFile[] {
  return [...withoutFileOverride(files, path), { path, content }];
}
