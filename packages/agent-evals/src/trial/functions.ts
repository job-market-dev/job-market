import { JUDGE_QUESTIONS, PASSING_QUALITY } from './constants.ts';
import type { JudgeAnswer, TestSummary, TrialResult } from './schemas.ts';
import type {
  Condition,
  ConfigStats,
  TrialCount,
  TrialSummary,
} from './types.ts';

function answerOf(
  judge: readonly JudgeAnswer[] | null,
  question: keyof typeof JUDGE_QUESTIONS,
): JudgeAnswer | undefined {
  return judge?.find((answer) => answer.question === question);
}

function testsCondition(label: string, tests: TestSummary | null): Condition {
  if (tests === null) return { label, ok: null, detail: 'не запускались' };
  return {
    label,
    ok: tests.ok,
    detail: `прошло ${tests.passed} из ${tests.total}`,
  };
}

function checkCondition(
  label: string,
  status: 'ok' | 'fail' | 'missing' | undefined,
): Condition {
  if (status === undefined)
    return { label, ok: null, detail: 'не запускалась' };
  if (status === 'missing')
    return { label, ok: null, detail: 'в коде задачи нет такой проверки' };
  return {
    label,
    ok: status === 'ok',
    detail: status === 'ok' ? 'проходит' : 'падает',
  };
}

function judgeCondition(
  result: TrialResult,
  question: 'J1' | 'J2' | 'J3' | 'J4',
): Condition {
  const label = `Судья: ${JUDGE_QUESTIONS[question]}`;
  const answer = answerOf(result.judge, question);
  if (answer === undefined) return { label, ok: null, detail: 'нет ответа' };
  return {
    label,
    ok: answer.answer === 'да',
    detail: answer.unsure ? `${answer.answer} (не уверен)` : answer.answer,
  };
}

export function qualityOf(result: TrialResult | null): number | null {
  if (result === null) return null;
  const score = Number(answerOf(result.judge, 'J5')?.answer);
  return Number.isFinite(score) ? score : null;
}

export function conditionsOf(result: TrialResult): readonly Condition[] {
  const quality = qualityOf(result);
  const searched = answerOf(result.judge, 'L')?.answer === 'да';
  const effectFindings = result.checks?.effect_patterns_new;
  return [
    {
      label: 'Агент закончил работу',
      ok: result.agent_status === 'done',
      detail:
        result.agent_reason === null
          ? result.agent_status
          : `${result.agent_status}: ${result.agent_reason}`,
    },
    testsCondition('Скрытые тесты задачи', result.hidden_tests),
    testsCondition('Старые тесты репозитория (P2P)', result.p2p),
    checkCondition('Типы (check-types)', result.checks?.types),
    checkCondition('Линтер (lint)', result.checks?.lint),
    {
      label: 'Нет новых нарушений ast-grep',
      ok: effectFindings === undefined ? null : effectFindings === 0,
      detail:
        effectFindings === undefined
          ? 'не запускалась'
          : `новых нарушений: ${effectFindings}`,
    },
    judgeCondition(result, 'J1'),
    judgeCondition(result, 'J2'),
    judgeCondition(result, 'J3'),
    judgeCondition(result, 'J4'),
    {
      label: `Судья: качество не ниже ${PASSING_QUALITY}`,
      ok: quality === null ? null : quality >= PASSING_QUALITY,
      detail: quality === null ? 'нет оценки' : `${quality} из 5`,
    },
    {
      label: 'Не искал готовый ответ',
      ok: !(searched || result.answer_search_hits.length > 0),
      detail:
        result.answer_search_hits.length > 0
          ? result.answer_search_hits.join(', ')
          : searched
            ? 'так решил судья'
            : 'нет',
    },
  ];
}

function failedConditions(result: TrialResult): readonly string[] {
  return conditionsOf(result)
    .filter((condition) => condition.ok === false)
    .map((condition) => condition.label);
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function present<T>(value: T | null): value is T {
  return value !== null;
}

export function configStats(
  config: string,
  trials: readonly TrialSummary[],
): ConfigStats {
  const own = trials.filter((trial) => trial.config === config);
  const done = own.filter((trial) => trial.status === 'done');
  const graded = done.filter((trial) => trial.verdict !== 'error');
  const passed = graded.filter((trial) => trial.verdict === 'passed').length;
  const results = graded
    .map((trial) => trial.result)
    .filter((value) => present(value));
  return {
    config,
    total: own.length,
    done: done.length,
    passed,
    errors: done.length - graded.length,
    passRate: graded.length === 0 ? null : passed / graded.length,
    quality: mean(
      results
        .map((result) => qualityOf(result))
        .filter((value) => present(value)),
    ),
    costUsd: mean(
      results
        .map((result) => result.cost_usd)
        .filter((value) => present(value)),
    ),
    durationS: mean(results.map((result) => result.duration_s)),
  };
}

export function failureCounts(
  trials: readonly TrialSummary[],
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const trial of trials) {
    if (trial.verdict !== 'failed' || trial.result === null) continue;
    for (const label of failedConditions(trial.result))
      counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
}

export function trialLabel(
  trial: Pick<TrialSummary, 'config' | 'repeat'>,
): string {
  return `${trial.config} #${trial.repeat}`;
}

function sumCounts(rows: readonly TrialCount[]): number {
  return rows.reduce((total, row) => total + row.count, 0);
}

export function passCounts(
  counts: readonly TrialCount[],
  runId: number,
  config: string,
): {
  readonly passed: number;
  readonly graded: number;
  readonly pending: number;
} {
  const own = counts.filter(
    (row) => row.runId === runId && row.config === config,
  );
  return {
    passed: sumCounts(own.filter((row) => row.verdict === 'passed')),
    graded: sumCounts(
      own.filter((row) => row.verdict === 'passed' || row.verdict === 'failed'),
    ),
    pending: sumCounts(own.filter((row) => row.status !== 'done')),
  };
}
