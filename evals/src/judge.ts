import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { buildMaterials } from './judge-materials.ts';
import {
  parseVote,
  searchAnswerHits,
  tally,
  unsureAnswer,
} from './judge-votes.ts';
import { evalsDir } from './shell.ts';
import { loadTask } from './task.ts';
import type { JudgeAnswer, JudgeVote, QuestionId } from './types.ts';

export const questions: readonly QuestionId[] = [
  'J1',
  'J2',
  'J3',
  'J4',
  'J5',
  'L',
];

const votesPerQuestion = 3;

const judgeDir = join(evalsDir, 'judge');

const voteSchema = JSON.stringify({
  type: 'object',
  properties: { answer: { type: 'string' }, reason: { type: 'string' } },
  required: ['answer', 'reason'],
});

export function questionPrompt(question: QuestionId): string {
  return `${readFileSync(join(judgeDir, '_header.md'), 'utf8')}\n\n${readFileSync(join(judgeDir, `${question}.md`), 'utf8')}`;
}

export function rubricVersion(): string {
  const text = readdirSync(judgeDir)
    .toSorted()
    .map((file) => readFileSync(join(judgeDir, file), 'utf8'))
    .join('\n');
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

type Invocation = { readonly stdout: string; readonly code: number };

function invoke(
  claude: string,
  args: readonly string[],
  input: string,
  cwd: string,
): Promise<Invocation> {
  return new Promise((resolve) => {
    const child = spawn(claude, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.resume();
    child.on('close', (code) => {
      resolve({ stdout, code: code ?? 1 });
    });
    child.stdin.end(input);
  });
}

async function askVote(
  options: JudgeRun,
  question: QuestionId,
  attemptsLeft = 2,
): Promise<{ vote: JudgeVote; raw: string }> {
  const args = [
    '-p',
    '--model',
    options.model,
    '--allowedTools',
    'Read,Grep,Glob',
    '--add-dir',
    options.workdir,
    '--output-format',
    'json',
    '--json-schema',
    voteSchema,
  ];
  if (attemptsLeft === 0) {
    return {
      vote: { answer: unsureAnswer, reason: 'ответ не разобран' },
      raw: '',
    };
  }
  const result = await invoke(
    options.claude,
    args,
    questionPrompt(question),
    options.materials,
  );
  const parsed = parseVote(question, result.stdout);
  if (parsed !== null) return { vote: parsed, raw: result.stdout };
  return askVote(options, question, attemptsLeft - 1);
}

type JudgeRun = {
  readonly claude: string;
  readonly model: string;
  readonly workdir: string;
  readonly materials: string;
  readonly out: string;
  readonly concurrency: number;
};

async function pool<T>(
  jobs: readonly (() => Promise<T>)[],
  concurrency: number,
): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    const index = next;
    next += 1;
    const job = jobs[index];
    if (job === undefined) return;
    results[index] = await job();
    return worker();
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

export async function judge(options: JudgeRun): Promise<JudgeAnswer[]> {
  const jobs = questions.flatMap((question) =>
    Array.from({ length: votesPerQuestion }, () => async () => ({
      question,
      ...(await askVote(options, question)),
    })),
  );
  const results = await pool(jobs, options.concurrency);
  const version = rubricVersion();
  mkdirSync(join(options.out, 'judge'), { recursive: true });
  return questions.map((question) => {
    const mine = results.filter((result) => result.question === question);
    const votes = mine.map((result) => result.vote);
    const { answer, unsure } = tally(question, votes);
    writeFileSync(
      join(options.out, 'judge', `${question}.json`),
      JSON.stringify(
        {
          question,
          prompt: questionPrompt(question),
          votes,
          raw: mine.map((result) => result.raw),
        },
        null,
        2,
      ),
    );
    const reason =
      votes.find((item) => item.answer === answer)?.reason ??
      votes[0]?.reason ??
      '';
    return { question, answer, reason, unsure, votes, rubric_version: version };
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      task: { type: 'string' },
      workdir: { type: 'string' },
      out: { type: 'string' },
      claude: { type: 'string', default: 'claude' },
      model: { type: 'string', default: 'opus' },
      concurrency: { type: 'string', default: '6' },
    },
  });
  if (
    values.task === undefined ||
    values.workdir === undefined ||
    values.out === undefined
  ) {
    throw new Error('нужны --task, --workdir, --out');
  }
  const materials = join(values.out, 'judge-materials');
  buildMaterials({
    task: loadTask(values.task),
    workdir: values.workdir,
    out: values.out,
    dir: materials,
  });
  const answers = await judge({
    claude: values.claude,
    model: values.model,
    workdir: values.workdir,
    materials,
    out: values.out,
    concurrency: Number(values.concurrency),
  });
  const hits = searchAnswerHits(
    readFileSync(join(values.out, 'transcript.jsonl'), 'utf8'),
  );
  writeFileSync(
    join(values.out, 'judge.json'),
    JSON.stringify({ answers, answer_search_hits: hits }, null, 2),
  );
  console.log(
    answers
      .map(
        (answer) =>
          `${answer.question}=${answer.answer}${answer.unsure ? '⚠' : ''}`,
      )
      .join(' '),
    hits.length > 0 ? `искал ответ: ${hits.join(', ')}` : '',
  );
}

if (import.meta.main) await main();
