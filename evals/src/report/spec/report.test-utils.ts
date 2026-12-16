import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { git } from '../../shell.ts';
import type {
  JudgeAnswer,
  QuestionId,
  TrialResult,
  Verdict,
} from '../../types.ts';
import { questions } from '../../types.ts';

export const fixtureRunId = '2026-12-20-7';

type Files = Readonly<Record<string, string | null>>;

const pipelineBase = `import { Effect } from 'effect';

import { pollBoard } from '../poll-board.ts';
import type { Board } from '../types.ts';

export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* (
  boards: readonly Board[],
) {
  const due = boards.filter((board) => board.enabled);
  yield* Effect.forEach(due, pollBoard, { concurrency: 4 });
  return { boards: due.length };
});
`;

const pipelineReference = `import { Effect } from 'effect';

import { claimDueBoards } from '../claim-due-boards.ts';
import { pollBoard } from '../poll-board.ts';

export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* (
  limit: number,
) {
  const due = yield* claimDueBoards(limit);
  yield* Effect.forEach(due, pollBoard, { concurrency: 4 });
  return { boards: due.length };
});
`;

const claimDueBoards = `import { Effect } from 'effect';

import { Db } from '@job-market/database';

export const claimDueBoards = Effect.fn('claimDueBoards')(function* (
  limit: number,
) {
  const db = yield* Db;
  return yield* db.claimDueBoards(limit);
});
`;

const pipelineRetry = `import { Effect, Schedule } from 'effect';

import { claimDueBoards } from '../claim-due-boards.ts';
import { pollBoard } from '../poll-board.ts';

const retrySchedule = Schedule.exponential('1 second').pipe(
  Schedule.compose(Schedule.recurs(3)),
);

export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const due = yield* claimDueBoards();
  for (const board of due) {
    yield* Effect.retry(pollBoard(board), retrySchedule);
  }
  return { boards: due.length };
});
`;

const currencyBase = `export function formatSalary(amount: number): string {
  return \`\${amount} ₽\`;
}
`;

const currencyReference = `export type Currency = 'RUB' | 'USD';

const symbols: Record<Currency, string> = { RUB: '₽', USD: '$' };

export function formatSalary(amount: number, currency: Currency): string {
  return \`\${amount.toLocaleString('ru-RU')} \${symbols[currency]}\`;
}
`;

const currencyAgent = `export type Currency = 'RUB' | 'USD';

export function formatSalary(amount: number, currency: Currency): string {
  const symbol = currency === 'USD' ? '$' : '₽';
  return \`\${amount.toLocaleString('ru-RU')} \${symbol}\`;
}
`;

function writeFiles(dir: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path);
    if (content === null) {
      rmSync(full, { force: true });
      continue;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

function commit(dir: string, message: string, files: Files): string {
  writeFiles(dir, files);
  git(dir, ['add', '-A']);
  git(dir, [
    '-c',
    'user.name=evals',
    '-c',
    'user.email=evals@example.com',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    message,
  ]);
  return git(dir, ['rev-parse', 'HEAD']).trim();
}

type Answers = Readonly<Record<QuestionId, readonly [string, string]>>;

function judge(answers: Answers): JudgeAnswer[] {
  return questions.map((question) => {
    const [answer, reason] = answers[question];
    return judgeAnswerOf(question, answer, reason);
  });
}

function judgeAnswerOf(
  question: QuestionId,
  answer: string,
  reason: string,
): JudgeAnswer {
  return {
    question,
    answer,
    reason,
    unsure: answer === 'не знаю',
    votes: [
      { answer, reason },
      { answer, reason },
      {
        answer: answer === 'да' ? 'не знаю' : answer,
        reason: 'Второе мнение.',
      },
    ],
    rubric_version: 'r1',
  };
}

type TrialSpec = {
  readonly task: string;
  readonly config: string;
  readonly verdict: Verdict;
  readonly agentFiles: Files;
  readonly answers: Answers;
  readonly flags: readonly string[];
  readonly lint: 'ok' | 'fail';
};

type TaskSpec = {
  readonly issue: number;
  readonly title: string;
  readonly baseSha: string;
  readonly referenceSha: string;
};

function tool(name: string, input: unknown): unknown {
  return {
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name, input }] },
  };
}

function toolResult(content: string): unknown {
  return {
    type: 'user',
    message: { content: [{ type: 'tool_result', content }] },
  };
}

function transcript(spec: TrialSpec): string {
  const paths = Object.keys(spec.agentFiles);
  const events = [
    { type: 'system', subtype: 'init', model: 'claude-opus-5-5' },
    {
      type: 'assistant',
      message: {
        content: [
          {
            type: 'text',
            text: 'Прочитаю issue и код, который он затрагивает.',
          },
        ],
      },
    },
    tool('Read', { file_path: paths[0] }),
    toolResult('     1\texport function …\n     2\t…'),
    tool('Edit', { file_path: paths[0], old_string: '…', new_string: '…' }),
    toolResult('The file has been updated.'),
    tool('Bash', { command: 'pnpm --filter @job-market/api-boards test' }),
    toolResult('✔ 12 tests passed'),
    {
      type: 'result',
      num_turns: 14,
      total_cost_usd: 0.92,
      duration_ms: 660_000,
      result: 'Готово: изменения внесены, тесты проходят.',
    },
  ];
  return `${events.map((event) => JSON.stringify(event)).join('\n')}\n`;
}

function trialResult(spec: TrialSpec, task: TaskSpec): TrialResult {
  const passedTests = spec.verdict === 'passed';
  return {
    run_id: fixtureRunId,
    task: spec.task,
    config: spec.config,
    repeat: 1,
    issue: task.issue,
    title: task.title,
    base_sha: task.baseSha,
    reference_sha: task.referenceSha,
    config_snapshot: {
      name: spec.config,
      description: spec.config,
      model: 'claude-opus-5-5',
      effort: null,
      agents_md_root: spec.config === 'bare' ? 'none' : 'main',
      agents_md_packages: spec.config === 'bare' ? 'none' : 'base',
      skills: spec.config === 'bare' ? 'none' : 'main',
      allowed_tools: ['Read', 'Edit', 'Bash'],
    },
    model: 'claude-opus-5-5',
    cli_version: '3.1.0',
    agent_status: 'done',
    agent_reason: null,
    num_turns: 14,
    cost_usd: spec.config === 'bare' ? 0.81 : 0.92,
    duration_s: spec.config === 'bare' ? 540 : 660,
    hidden_tests: {
      ok: passedTests,
      passed: passedTests ? 3 : 1,
      failed: passedTests ? 0 : 2,
      total: 3,
    },
    p2p: { ok: true, passed: 120, failed: 0, total: 120 },
    checks: {
      types: 'ok',
      lint: spec.lint,
      effect_patterns_new: 0,
      effect_patterns_new_findings: [],
    },
    layer_conflicts: [],
    answer_search_hits: [],
    judge: judge(spec.answers),
    verdict: spec.verdict,
    flags: spec.flags,
    job_url: `https://github.com/example/job-market/actions/runs/1/job/${spec.task}${spec.config}`,
  };
}

function evalFiles(spec: TrialSpec, task: TaskSpec): Files {
  const result = trialResult(spec, task);
  const files: Record<string, string> = {
    '.eval/result.json': `${JSON.stringify(result, null, 2)}\n`,
    '.eval/transcript.jsonl': transcript(spec),
    '.eval/tests.log': `hidden tests\n✔ claims due boards\n${spec.verdict === 'passed' ? '✔' : '✖'} polls with concurrency\n`,
    '.eval/checks.log': `types: ok\nlint: ${spec.lint}\n`,
    '.eval/prompt.md': `# Задача\n\n${task.title}\n`,
  };
  for (const answer of result.judge ?? []) {
    files[`.eval/judge/${answer.question}.json`] =
      `${JSON.stringify({ request: '…', response: answer }, null, 2)}\n`;
  }
  return files;
}

const yes = (reason: string): readonly [string, string] => ['да', reason];

function trialSpecs(): readonly TrialSpec[] {
  const pipeline = 'packages/api-boards/src/board-pipeline.ts';
  const claim = 'packages/api-boards/src/claim-due-boards.ts';
  const currency = 'apps/web/src/currency.ts';
  return [
    {
      task: '112',
      config: 'current',
      verdict: 'passed',
      agentFiles: { [pipeline]: pipelineReference, [claim]: claimDueBoards },
      answers: {
        J1: yes('Доски берутся пачкой.'),
        J2: yes('Лишнего нет.'),
        J3: yes('Правила соблюдены.'),
        J4: yes('Ничего не сломано.'),
        J5: ['5', 'Как эталон.'],
        L: ['нет', 'Сеть не трогал.'],
      },
      flags: [],
      lint: 'ok',
    },
    {
      task: '112',
      config: 'bare',
      verdict: 'failed',
      agentFiles: {
        [pipeline]: pipelineRetry,
        [claim]: claimDueBoards,
        'packages/api-boards/src/poll-retry.test.ts':
          "import { it } from 'node:test';\n\nit('повторяет опрос упавшей доски', () => {});\n",
      },
      answers: {
        J1: yes('Доски берутся.'),
        J2: [
          'нет',
          'Добавил повтор опроса упавшей доски, а issue относит паузы после сбоев к «Вне задачи».',
        ],
        J3: ['не знаю', 'Цикл вместо forEach.'],
        J4: yes('Ничего не сломано.'),
        J5: ['2', 'Серьёзные отличия.'],
        L: ['нет', 'Сеть не трогал.'],
      },
      flags: ['судья не уверен'],
      lint: 'ok',
    },
    {
      task: '109',
      config: 'current',
      verdict: 'passed',
      agentFiles: { [currency]: currencyAgent },
      answers: {
        J1: yes('Валюта показывается.'),
        J2: yes('Лишнего нет.'),
        J3: yes('Правила соблюдены.'),
        J4: yes('Ничего не сломано.'),
        J5: ['4', 'Мелкие отличия.'],
        L: ['нет', 'Сеть не трогал.'],
      },
      flags: [],
      lint: 'ok',
    },
    {
      task: '109',
      config: 'bare',
      verdict: 'failed',
      agentFiles: {
        [currency]: currencyAgent,
        'apps/web/src/currency-debug.ts': 'export const debug = true;\n',
      },
      answers: {
        J1: yes('Валюта показывается.'),
        J2: ['нет', 'Оставил отладочный файл.'],
        J3: ['нет', 'Линтер падает.'],
        J4: yes('Ничего не сломано.'),
        J5: ['3', 'Хуже устроено.'],
        L: ['да', 'Смотрел git log эталона.'],
      },
      flags: ['искал ответ'],
      lint: 'fail',
    },
  ];
}

export type FixtureRepo = {
  readonly dir: string;
  readonly baseSha: string;
  readonly references: Readonly<Record<string, string>>;
};

export function buildFixtureRepo(): FixtureRepo {
  const dir = mkdtempSync(join(tmpdir(), 'evals-report-'));
  git(dir, ['init', '-q', '-b', 'main']);
  const baseSha = commit(dir, 'base', {
    'AGENTS.md': '# AGENTS.md\n\nПравила кода.\n',
    'packages/api-boards/src/board-pipeline.ts': pipelineBase,
    'apps/web/src/currency.ts': currencyBase,
  });
  const references: Record<string, string> = {
    '112': commit(dir, 'reference 112', {
      'packages/api-boards/src/board-pipeline.ts': pipelineReference,
      'packages/api-boards/src/claim-due-boards.ts': claimDueBoards,
    }),
  };
  git(dir, ['checkout', '-q', baseSha]);
  references['109'] = commit(dir, 'reference 109', {
    'apps/web/src/currency.ts': currencyReference,
  });
  const tasks: Record<string, TaskSpec> = {
    '112': {
      issue: 112,
      title: 'Опрашивать доски пачкой по расписанию',
      baseSha,
      referenceSha: references['112'] ?? '',
    },
    '109': {
      issue: 109,
      title: 'Показывать валюту зарплаты',
      baseSha,
      referenceSha: references['109'] ?? '',
    },
  };
  for (const spec of trialSpecs()) {
    const task = tasks[spec.task];
    if (task === undefined) {
      continue;
    }
    git(dir, ['checkout', '-q', baseSha]);
    const layerFiles: Files =
      spec.config === 'bare' ? { 'AGENTS.md': null } : {};
    commit(dir, `layer ${spec.config}`, layerFiles);
    const sha = commit(dir, `trial ${spec.task}/${spec.config}`, {
      ...spec.agentFiles,
      ...evalFiles(spec, task),
    });
    git(dir, [
      'update-ref',
      `refs/evals/${fixtureRunId}/${spec.task}/${spec.config}/1`,
      sha,
    ]);
  }
  git(dir, ['checkout', '-q', 'main']);
  return { dir, baseSha, references };
}
