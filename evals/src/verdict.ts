import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { loadConfig } from './config.ts';
import type { Grade } from './grade.ts';
import { hasKeys, readJsonFile } from './json.ts';
import { checksClean, qualityPassed, searchedForAnswer } from './pass-rules.ts';
import type { AgentSummary } from './run-agent.ts';
import { loadTask } from './task.ts';
import type { JudgeAnswer, TrialResult, Verdict } from './types.ts';

export type VerdictInput = {
  readonly agent: AgentSummary;
  readonly grade: Grade | null;
  readonly judge: readonly JudgeAnswer[] | null;
  readonly answerSearchHits: readonly string[];
};

const yesQuestions = ['J1', 'J2', 'J3', 'J4'] as const;

function answerOf(
  judge: readonly JudgeAnswer[],
  question: string,
): string | undefined {
  return judge.find((answer) => answer.question === question)?.answer;
}

export function flagsOf(input: VerdictInput): string[] {
  const flags: string[] = [];
  if (
    input.answerSearchHits.length > 0 ||
    searchedForAnswer(answerOf(input.judge ?? [], 'L'))
  )
    flags.push('искал ответ');
  const unsure = (input.judge ?? [])
    .filter((answer) => answer.unsure)
    .map((answer) => answer.question);
  if (unsure.length > 0) flags.push(`судья не уверен: ${unsure.join(', ')}`);
  if (input.grade !== null && input.grade.layer_conflicts.length > 0)
    flags.push('правил файлы конфига');
  if (input.agent.agent_status === 'blocked')
    flags.push('агент остановился (blocked)');
  if (input.agent.agent_status === 'timeout') flags.push('таймаут агента');
  if (input.agent.agent_status !== 'error' && input.grade === null)
    flags.push('оценка не дошла до конца');
  return flags;
}

function checksPassed(grade: Grade): boolean {
  return (
    grade.hidden_tests.ok &&
    grade.p2p.ok &&
    checksClean(grade.checks) &&
    grade.checks.effect_patterns_new === 0
  );
}

function judgePassed(judge: readonly JudgeAnswer[]): boolean {
  return (
    yesQuestions.every((question) => answerOf(judge, question) === 'да') &&
    qualityPassed(Number(answerOf(judge, 'J5'))) &&
    !searchedForAnswer(answerOf(judge, 'L'))
  );
}

export function verdictOf(input: VerdictInput): Verdict {
  if (input.agent.agent_status === 'error') return 'error';
  if (input.grade === null || input.judge === null) return 'failed';
  if (input.answerSearchHits.length > 0) return 'failed';
  return checksPassed(input.grade) && judgePassed(input.judge)
    ? 'passed'
    : 'failed';
}

function isAgentSummary(value: unknown): value is AgentSummary {
  return hasKeys(value, ['agent_status', 'duration_s']);
}

function isGrade(value: unknown): value is Grade {
  return hasKeys(value, ['hidden_tests', 'p2p', 'checks', 'layer_conflicts']);
}

type Judged = { answers: JudgeAnswer[]; answer_search_hits: string[] };

function isJudged(value: unknown): value is Judged {
  return hasKeys(value, ['answers', 'answer_search_hits']);
}

function main(): void {
  const { values } = parseArgs({
    options: {
      run: { type: 'string' },
      task: { type: 'string' },
      config: { type: 'string' },
      repeat: { type: 'string' },
      out: { type: 'string' },
      'job-url': { type: 'string' },
    },
  });
  const { run, task: taskId, config: configName, repeat, out } = values;
  if (
    run === undefined ||
    taskId === undefined ||
    configName === undefined ||
    repeat === undefined ||
    out === undefined
  ) {
    throw new Error('нужны --run, --task, --config, --repeat, --out');
  }
  const task = loadTask(taskId);
  const agent = readJsonFile(join(out, 'agent.json'), isAgentSummary) ?? {
    agent_status: 'error',
    agent_reason: 'агент не запустился: шаг упал до него',
    model: null,
    cli_version: null,
    num_turns: null,
    cost_usd: null,
    duration_s: 0,
  };
  const grade =
    agent.agent_status === 'error'
      ? null
      : readJsonFile(join(out, 'grade.json'), isGrade);
  const judged =
    agent.agent_status === 'error'
      ? null
      : readJsonFile(join(out, 'judge.json'), isJudged);
  const input: VerdictInput = {
    agent,
    grade,
    judge: judged?.answers ?? null,
    answerSearchHits: judged?.answer_search_hits ?? [],
  };
  const result: TrialResult = {
    run_id: run,
    task: task.id,
    config: configName,
    repeat: Number(repeat),
    issue: task.issue,
    title: task.title,
    base_sha: task.baseSha,
    reference_sha: task.referenceSha,
    config_snapshot: loadConfig(configName),
    ...agent,
    hidden_tests: grade?.hidden_tests ?? null,
    p2p: grade?.p2p ?? null,
    checks: grade?.checks ?? null,
    layer_conflicts: grade?.layer_conflicts ?? [],
    answer_search_hits: input.answerSearchHits,
    judge: input.judge,
    verdict: verdictOf(input),
    flags: flagsOf(input),
    job_url: values['job-url'] ?? null,
  };
  writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    `${task.id} × ${configName} × ${repeat}: ${result.verdict}${result.flags.length > 0 ? ` (${result.flags.join('; ')})` : ''}`,
  );
}

if (import.meta.main) main();
