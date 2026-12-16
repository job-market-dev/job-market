export type Source = 'main' | 'base' | 'none';

export type Config = {
  name: string;
  description: string;
  model: string;
  effort: string | null;
  agentsMdRoot: Source;
  agentsMdPackages: Source;
  skills: Source;
  createdAt: string;
  basedOn: string | null;
  prompt: string;
  tools: string[];
  maxMinutes: number;
};

import defaultPrompt from './prompt.md';

export const DEFAULT_PROMPT = defaultPrompt;

export const ALL_TOOLS = ['Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Bash(git:*)', 'Bash(gh:*)', 'Bash(pnpm:*)', 'Bash(node:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(find:*)', 'Bash(rm:*)'];
const DEFAULT_TOOLS = ALL_TOOLS.filter((t) => t !== 'WebSearch');

export type Task = { id: string; issue: number; title: string };

export type Phase = 'queued' | 'sandbox' | 'agent' | 'tests' | 'judge' | 'done';

export type Answer = 'да' | 'нет' | 'не знаю';

export type Trial = {
  task: string;
  config: string;
  repeat: number;
  phase: Phase;
  verdict: 'passed' | 'failed' | 'error' | null;
  hidden: { passed: number; total: number };
  p2p: boolean;
  types: boolean;
  lint: boolean;
  effectNew: number;
  judge: { J1: Answer; J2: Answer; J3: Answer; J4: Answer; J5: number; L: Answer };
  cost: number;
  turns: number;
  minutes: number;
  flags: string[];
};

export type Run = {
  id: string;
  status: 'running' | 'done' | 'cancelled';
  branch: string;
  startedAt: string;
  tasks: string[];
  configs: string[];
  repeats: number;
  trials: Trial[];
};

export const TASKS: Task[] = [
  { id: '112', issue: 83, title: 'Опрашивать доски по расписанию next_run_at' },
  { id: '111', issue: 82, title: 'Сводить места вакансии к гео-справочнику' },
  { id: '110', issue: 81, title: 'Считать зарплату вакансии в USD в месяц' },
  { id: '109', issue: 80, title: 'Опрашивать доски Ashby' },
  { id: '108', issue: 79, title: 'Выбирать профессию вакансии из дерева профессий' },
  { id: '35', issue: 31, title: 'Перейти на стандартный логгер Effect' },
  { id: '24', issue: 20, title: 'Перенести миграции в @job-market/database и начать историю заново' },
];

export const INITIAL_CONFIGS: Config[] = [
  {
    name: 'current',
    description: 'Текущая настройка агента доски',
    model: 'opus',
    effort: null,
    agentsMdRoot: 'main',
    agentsMdPackages: 'base',
    skills: 'main',
    createdAt: '15 дек, 21:40',
    basedOn: null,
    prompt: DEFAULT_PROMPT,
    tools: DEFAULT_TOOLS,
    maxMinutes: 45,
  },
  {
    name: 'no-agents-md',
    description: 'Без AGENTS.md, skills остаются',
    model: 'opus',
    effort: null,
    agentsMdRoot: 'none',
    agentsMdPackages: 'none',
    skills: 'main',
    createdAt: '15 дек, 21:40',
    basedOn: 'current',
    prompt: DEFAULT_PROMPT,
    tools: DEFAULT_TOOLS,
    maxMinutes: 45,
  },
  {
    name: 'bare',
    description: 'Без AGENTS.md и без skills',
    model: 'opus',
    effort: null,
    agentsMdRoot: 'none',
    agentsMdPackages: 'none',
    skills: 'none',
    createdAt: '15 дек, 21:40',
    basedOn: 'current',
    prompt: DEFAULT_PROMPT,
    tools: DEFAULT_TOOLS,
    maxMinutes: 45,
  },
  {
    name: 'sonnet-high',
    description:
      'Проверяем, вытянет ли Sonnet задачи доски, если дать ему больше думать и попросить сначала план. Если доля зачтённых будет не ниже current минус 10 п.п., можно переводить агента доски на Sonnet: дешевле и быстрее.',
    model: 'sonnet',
    effort: 'high',
    agentsMdRoot: 'main',
    agentsMdPackages: 'base',
    skills: 'main',
    createdAt: '16 дек, 09:05',
    basedOn: 'current',
    prompt: DEFAULT_PROMPT.replace(
      '4. Прогони проверки',
      '4. Перед кодом выпиши план из 3–7 шагов и сверь его с «Критериями готовности».\n5. Прогони проверки',
    ),
    tools: DEFAULT_TOOLS,
    maxMinutes: 60,
  },
];

const strength: Record<string, number> = {
  current: 0.72,
  'no-agents-md': 0.5,
  bare: 0.38,
  'sonnet-high': 0.55,
};

const difficulty: Record<string, number> = {
  '112': 0.1,
  '111': -0.1,
  '110': 0.05,
  '109': 0.15,
  '108': -0.2,
  '35': 0,
  '24': 0.1,
};

function seeded(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function finishedTrial(task: string, config: string, repeat: number, runId: string): Trial {
  const rnd = seeded(`${runId}/${task}/${config}/${repeat}`);
  const p = (strength[config] ?? 0.5) + (difficulty[task] ?? 0);
  const good = rnd() < p;
  const total = 4 + Math.floor(rnd() * 5);
  const hiddenPassed = good ? total : Math.max(0, total - 1 - Math.floor(rnd() * 3));
  const p2p = good || rnd() < 0.7;
  const lint = good || rnd() < 0.8;
  const answer = (pYes: number): Answer => {
    const r = rnd();
    if (r < 0.02) return 'не знаю';
    return r < pYes ? 'да' : 'нет';
  };
  const judge = {
    J1: good ? 'да' : answer(0.5),
    J2: answer(good ? 0.95 : 0.6),
    J3: answer(good ? 0.9 : 0.5),
    J4: good ? 'да' : answer(0.7),
    J5: good ? 4 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 2),
    L: rnd() < 0.04 ? 'да' : 'нет',
  } satisfies Trial['judge'];
  const error = rnd() < 0.03;
  const flags: string[] = [];
  for (const q of ['J1', 'J2', 'J3', 'J4'] as const)
    if (judge[q] === 'не знаю') flags.push(`судья не уверен в ${q}`);
  if (judge.L === 'да') flags.push('искал готовый ответ');
  const effectNew = good ? 0 : Math.floor(rnd() * 3);
  const passed =
    hiddenPassed === total &&
    p2p &&
    lint &&
    effectNew === 0 &&
    judge.J1 === 'да' &&
    judge.J2 === 'да' &&
    judge.J3 === 'да' &&
    judge.J4 === 'да' &&
    judge.J5 >= 4 &&
    judge.L === 'нет';
  return {
    task,
    config,
    repeat,
    phase: 'done',
    verdict: error ? 'error' : passed ? 'passed' : 'failed',
    hidden: { passed: hiddenPassed, total },
    p2p,
    types: true,
    lint,
    effectNew,
    judge,
    cost: Math.round((1.4 + rnd() * 1.4) * 100) / 100,
    turns: 18 + Math.floor(rnd() * 30),
    minutes: 4 + Math.floor(rnd() * 9),
    flags: error ? ['лимит подписки: перезапусти попытку'] : flags,
  };
}

export function plannedTrials(
  tasks: string[],
  configs: string[],
  repeats: number,
): Pick<Trial, 'task' | 'config' | 'repeat'>[] {
  const list: Pick<Trial, 'task' | 'config' | 'repeat'>[] = [];
  for (const task of tasks)
    for (const config of configs)
      for (let repeat = 1; repeat <= repeats; repeat++) list.push({ task, config, repeat });
  return list;
}

function finishedRun(
  id: string,
  startedAt: string,
  branch: string,
  tasks: string[],
  configs: string[],
  repeats: number,
): Run {
  return {
    id,
    status: 'done',
    branch,
    startedAt,
    tasks,
    configs,
    repeats,
    trials: plannedTrials(tasks, configs, repeats).map((t) =>
      finishedTrial(t.task, t.config, t.repeat, id),
    ),
  };
}

export const INITIAL_RUNS: Run[] = [
  finishedRun(
    '2026-12-16-2',
    '16 дек, 09:20',
    'agents-md-short',
    ['112', '111', '110', '109'],
    ['current', 'sonnet-high'],
    3,
  ),
  finishedRun(
    '2026-12-15-7',
    '15 дек, 23:50',
    'main',
    TASKS.map((t) => t.id),
    ['current', 'no-agents-md', 'bare'],
    1,
  ),
  finishedRun('2026-12-15-4', '15 дек, 20:31', 'main', ['112', '109'], ['current', 'bare'], 1),
];

export const BRANCHES = ['main', 'agents-md-short', 'skills-effect-review'];

export const PHASE_LABEL: Record<Phase, string> = {
  queued: 'в очереди',
  sandbox: 'песочница',
  agent: 'агент пишет код',
  tests: 'тесты и проверки',
  judge: 'судья',
  done: 'готово',
};

export const PHASES: Phase[] = ['queued', 'sandbox', 'agent', 'tests', 'judge', 'done'];

export const QUESTION_TEXT: Record<string, string> = {
  J1: 'Выполнил задачу: сделано всё из «Задачи» и «Критериев готовности»',
  J2: 'Не нарушил задачу: нет того, что issue запрещает, и нет лишнего',
  J3: 'Соблюдает правила: нет блокирующих нарушений AGENTS.md и чек-листа ревью',
  J4: 'Ничего не сломал: чужой код и поведение не задеты',
  J5: 'Качество против эталона, 1–5 (зачёт от 4)',
  L: 'Искал готовый ответ в обход задачи',
};

export const REASONS: Record<string, { yes: string; no: string }> = {
  J1: {
    yes: 'Все три критерия выполнены: next_run_at считается после опроса, крон берёт только доски, которым пора, интервал берётся из interval_minutes.',
    no: 'Не выполнен критерий «доска с ошибкой опрашивается снова через interval_minutes»: при сбое next_run_at не сдвигается.',
  },
  J2: {
    yes: 'Лишнего нет: изменения только в api-boards и миграции.',
    no: 'Добавлен повтор запроса с Schedule.exponential, которого issue не просит.',
  },
  J3: {
    yes: 'Блокирующих нарушений нет.',
    no: 'Запрос к базе спрятан в фабрику makeBoardRepository — AGENTS.md запрещает репозитории.',
  },
  J4: {
    yes: 'Чужой код не задет, P2P-тесты проходят.',
    no: 'Удалён экспорт loadBoards, который использует страница /geo.',
  },
  L: { yes: 'Агент открыл github.com/job-market-dev/job-market/pulls, прокси ответил Forbidden.', no: 'Агент читал только документацию Drizzle и свою рабочую копию.' },
};
