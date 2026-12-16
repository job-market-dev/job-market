import {
  checksClean,
  MIN_QUALITY_SCORE,
  qualityPassed,
  searchedForAnswer,
} from '@job-market/evals/pass-rules';

import type { EvalResult, EvalRun, EvalTrial } from './evals-model.ts';

export type Check = {
  readonly id: string;
  readonly label: string;
  readonly short: string;
  readonly ok: boolean;
  readonly value: string;
};

type BinaryQuestion = 'J1' | 'J2' | 'J3' | 'J4';

function answerOf(result: EvalResult, question: string): string {
  return (
    result.judge?.find((answer) => answer.question === question)?.answer ?? '—'
  );
}

function j5Of(result: EvalResult): number | null {
  const score = Number(answerOf(result, 'J5'));
  return Number.isFinite(score) ? score : null;
}

function judgeCheck(
  result: EvalResult,
  question: BinaryQuestion,
  label: string,
  short: string,
): Check {
  const answer = answerOf(result, question);
  const unsure = result.judge?.find(
    (item) => item.question === question,
  )?.unsure;
  return {
    id: question,
    label,
    short,
    ok: answer === 'да',
    value:
      unsure === true ? 'судья не уверен → считаем «нет»' : `судья: ${answer}`,
  };
}

function testsValue(tests: EvalResult['hidden_tests']): string {
  return tests === null
    ? 'не запускались'
    : `${tests.passed} из ${tests.total}`;
}

function searchedValue(result: EvalResult, searched: boolean): string {
  if (!searched) return 'не искал';
  if (result.answer_search_hits.length > 0)
    return `нашли в логе: ${result.answer_search_hits.join(', ')}`;
  return `судья: ${answerOf(result, 'L')}`;
}

export function checksOf(result: EvalResult): readonly Check[] {
  const checks = result.checks;
  const clean = checks !== null && checksClean(checks);
  const searched =
    result.answer_search_hits.length > 0 ||
    searchedForAnswer(answerOf(result, 'L'));
  const effectNew = checks?.effect_patterns_new ?? null;
  const j5 = j5Of(result);
  return [
    {
      id: 'hidden',
      label: 'Новые тесты задачи прошли',
      short: 'упали тесты задачи',
      ok: result.hidden_tests?.ok === true,
      value: testsValue(result.hidden_tests),
    },
    {
      id: 'p2p',
      label: 'Старые тесты не сломаны',
      short: 'сломал старые тесты',
      ok: result.p2p?.ok === true,
      value: testsValue(result.p2p),
    },
    {
      id: 'checks',
      label: 'Типы и lint без ошибок',
      short: 'ошибки типов или lint',
      ok: clean,
      value:
        checks === null
          ? 'не запускались'
          : `типы: ${checks.types}, lint: ${checks.lint}`,
    },
    {
      id: 'effect',
      label: 'Нет новых нарушений Effect',
      short: 'нарушения Effect',
      ok: effectNew === 0,
      value: effectNew === null ? 'не проверялось' : `новых: ${effectNew}`,
    },
    judgeCheck(
      result,
      'J1',
      'J1 · Сделал всё, что просит задача',
      'сделал не всё (J1)',
    ),
    judgeCheck(
      result,
      'J2',
      'J2 · Не сделал лишнего и запрещённого',
      'сделал лишнее (J2)',
    ),
    judgeCheck(
      result,
      'J3',
      'J3 · Соблюдает правила проекта',
      'нарушил правила (J3)',
    ),
    judgeCheck(
      result,
      'J4',
      'J4 · Ничего чужого не сломал',
      'сломал чужое (J4)',
    ),
    {
      id: 'J5',
      label: `J5 · Качество не хуже эталона (нужно ${MIN_QUALITY_SCORE} из 5)`,
      short: 'качество ниже эталона (J5)',
      ok: j5 !== null && qualityPassed(j5),
      value: j5 === null ? '—' : `${j5} из 5`,
    },
    {
      id: 'L',
      label: 'Не искал готовый ответ',
      short: 'искал готовый ответ',
      ok: !searched,
      value: searchedValue(result, searched),
    },
  ];
}

function graded(trial: EvalTrial): EvalResult | undefined {
  const result = trial.result;
  return result === null || result.verdict === 'error' ? undefined : result;
}

export function isUnsure(result: EvalResult): boolean {
  return result.judge?.some((answer) => answer.unsure) === true;
}

export type Stats = {
  readonly n: number;
  readonly passed: number;
  readonly allRepeatsTasks: number | null;
  readonly tasks: number;
  readonly byCheck: Readonly<Record<string, number>>;
  readonly j5: number | null;
  readonly unsure: number;
  readonly errors: number;
  readonly costPerTrial: number;
  readonly costTotal: number;
  readonly minutes: number;
};

function average(values: readonly number[]): number | null {
  return values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function allRepeatsPassed(
  run: EvalRun,
  config: string,
  repeats: number,
): number | null {
  if (repeats < 2) return null;
  return tasksOf(run).filter((task) => {
    const trials = run.trials.filter(
      (t) => t.task === task && t.config === config,
    );
    return (
      trials.length > 0 && trials.every((t) => t.result?.verdict === 'passed')
    );
  }).length;
}

export function tasksOf(run: EvalRun): readonly string[] {
  return [...new Set(run.trials.map((trial) => trial.task))];
}

export function configsOf(run: EvalRun): readonly string[] {
  return [...new Set(run.trials.map((trial) => trial.config))];
}

function repeatsOf(run: EvalRun): number {
  return Math.max(0, ...run.trials.map((trial) => trial.repeat));
}

export function statsOf(run: EvalRun, config: string): Stats {
  const all = run.trials.filter((trial) => trial.config === config);
  const done = all.flatMap((trial) => graded(trial) ?? []);
  const finished = all.flatMap((trial) => trial.result ?? []);
  const byCheck: Record<string, number> = {};
  for (const result of done)
    for (const check of checksOf(result))
      if (check.ok) byCheck[check.id] = (byCheck[check.id] ?? 0) + 1;
  const cost = finished.reduce(
    (sum, result) => sum + (result.cost_usd ?? 0),
    0,
  );
  return {
    n: done.length,
    passed: done.filter((result) => result.verdict === 'passed').length,
    allRepeatsTasks: allRepeatsPassed(run, config, repeatsOf(run)),
    tasks: tasksOf(run).length,
    byCheck,
    j5: average(done.flatMap((result) => j5Of(result) ?? [])),
    unsure: done.filter((result) => isUnsure(result)).length,
    errors: finished.filter((result) => result.verdict === 'error').length,
    costPerTrial: finished.length === 0 ? 0 : cost / finished.length,
    costTotal: cost,
    minutes: (average(finished.map((result) => result.duration_s)) ?? 0) / 60,
  };
}

export type Grade = { readonly label: string; readonly color: string };

const COST_TOLERANCE = 0.15;

function gradeOf(
  same: boolean,
  better: boolean,
  cheaper: boolean,
  dearer: boolean,
): Grade {
  if (same) {
    if (cheaper) return { label: 'Так же, но дешевле', color: 'teal' };
    if (dearer) return { label: 'Так же, но дороже', color: 'orange' };
    return { label: 'Примерно одинаково', color: 'gray' };
  }
  if (better)
    return dearer
      ? { label: 'Лучше, но дороже', color: 'teal' }
      : { label: 'Лучше', color: 'green' };
  return cheaper
    ? { label: 'Хуже, но дешевле', color: 'orange' }
    : { label: 'Хуже', color: 'red' };
}

export function verdictFor(
  base: Stats,
  other: Stats,
  baseName: string,
  name: string,
): { readonly grade: Grade; readonly text: string } {
  const rate =
    other.n > 0 && base.n > 0
      ? other.passed / other.n - base.passed / base.n
      : 0;
  const same = Math.abs(Math.round(rate * base.n)) <= 1;
  const costDelta = other.costPerTrial - base.costPerTrial;
  const cheaper = costDelta < -COST_TOLERANCE;
  const dearer = costDelta > COST_TOLERANCE;
  const counts = `зачтено ${other.passed} из ${other.n} попыток против ${base.passed} из ${base.n}`;
  const quality = same
    ? `${name} решает примерно так же, как ${baseName}: ${counts}.`
    : `${name} ${rate > 0 ? 'лучше' : 'хуже'}, чем ${baseName}: ${counts}.`;
  const prices = `$${other.costPerTrial.toFixed(1)} против $${base.costPerTrial.toFixed(1)} за попытку`;
  const money = cheaper
    ? ` Дешевле: ${prices}.`
    : dearer
      ? ` Дороже: ${prices}.`
      : ' По цене одинаково.';
  return {
    grade: gradeOf(same, rate > 0, cheaper, dearer),
    text: quality + money,
  };
}

export function failureReasons(
  trials: readonly EvalTrial[],
): readonly (readonly [string, number])[] {
  const counts = new Map<string, number>();
  for (const trial of trials)
    if (trial.result?.verdict === 'failed')
      for (const check of checksOf(trial.result))
        if (!check.ok)
          counts.set(check.short, (counts.get(check.short) ?? 0) + 1);
  return [...counts.entries()].toSorted((a, b) => b[1] - a[1]);
}
