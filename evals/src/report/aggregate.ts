import type {
  HumanLabel,
  JudgeAnswer,
  QuestionId,
  TrialResult,
} from '../types.ts';

export type CellTrial = Pick<
  TrialResult,
  | 'verdict'
  | 'judge'
  | 'cost_usd'
  | 'duration_s'
  | 'flags'
  | 'hidden_tests'
  | 'p2p'
  | 'checks'
>;

export type Range = {
  readonly mean: number;
  readonly min: number;
  readonly max: number;
};

export type BinaryQuestion = 'J1' | 'J2' | 'J3' | 'J4';

export type Cell =
  | { readonly status: 'no-data' }
  | {
      readonly status: 'ok';
      readonly n: number;
      readonly errors: number;
      readonly graded: number;
      readonly passed: number;
      readonly passRate: number | null;
      readonly allPassed: boolean;
      readonly j5: Range | null;
      readonly costUsd: number | null;
      readonly durationS: number | null;
      readonly flags: number;
      readonly testsOk: number;
      readonly checksOk: number;
      readonly judgeYes: Readonly<Record<BinaryQuestion, number>>;
    };

export type ConfigTotal = {
  readonly tasks: number;
  readonly mean: number | null;
  readonly stderr: number | null;
};

export const questions: readonly QuestionId[] = [
  'J1',
  'J2',
  'J3',
  'J4',
  'J5',
  'L',
];

const binaryQuestions: readonly BinaryQuestion[] = ['J1', 'J2', 'J3', 'J4'];

function mean(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function present<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

export function judgeAnswer(
  judge: readonly JudgeAnswer[] | null,
  question: QuestionId,
): string | undefined {
  return judge?.find((answer) => answer.question === question)?.answer;
}

function j5Score(trial: CellTrial): number | undefined {
  const answer = judgeAnswer(trial.judge, 'J5');
  const score = Number(answer);
  return answer === undefined || Number.isNaN(score) ? undefined : score;
}

function range(values: readonly number[]): Range | null {
  const average = mean(values);
  if (average === null) {
    return null;
  }
  return {
    mean: average,
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

function testsOk(trial: CellTrial): boolean {
  return trial.hidden_tests?.ok === true && trial.p2p?.ok === true;
}

function checksOk(trial: CellTrial): boolean {
  return (
    trial.checks?.types === 'ok' &&
    trial.checks.lint === 'ok' &&
    trial.checks.effect_patterns_new === 0
  );
}

function countYes(
  trials: readonly CellTrial[],
): Record<BinaryQuestion, number> {
  const counts = { J1: 0, J2: 0, J3: 0, J4: 0 };
  for (const question of binaryQuestions) {
    counts[question] = trials.filter(
      (trial) => judgeAnswer(trial.judge, question) === 'да',
    ).length;
  }
  return counts;
}

export function aggregateCell(trials: readonly CellTrial[]): Cell {
  if (trials.length === 0) {
    return { status: 'no-data' };
  }
  const graded = trials.filter((trial) => trial.verdict !== 'error');
  const passed = graded.filter((trial) => trial.verdict === 'passed').length;
  return {
    status: 'ok',
    n: trials.length,
    errors: trials.length - graded.length,
    graded: graded.length,
    passed,
    passRate: graded.length === 0 ? null : passed / graded.length,
    allPassed: graded.length > 0 && passed === graded.length,
    j5: range(
      trials.map((trial) => j5Score(trial)).filter((value) => present(value)),
    ),
    costUsd: mean(
      trials.map((trial) => trial.cost_usd).filter((value) => present(value)),
    ),
    durationS: mean(trials.map((trial) => trial.duration_s)),
    flags: trials.reduce((sum, trial) => sum + trial.flags.length, 0),
    testsOk: graded.filter((trial) => testsOk(trial)).length,
    checksOk: graded.filter((trial) => checksOk(trial)).length,
    judgeYes: countYes(graded),
  };
}

export function configTotal(cells: readonly Cell[]): ConfigTotal {
  const rates = cells
    .map((cell) => (cell.status === 'ok' ? cell.passRate : null))
    .filter((value) => present(value));
  const average = mean(rates);
  if (average === null || rates.length < 2) {
    return { tasks: rates.length, mean: average, stderr: null };
  }
  const variance =
    rates.reduce((sum, rate) => sum + (rate - average) ** 2, 0) /
    (rates.length - 1);
  return {
    tasks: rates.length,
    mean: average,
    stderr: Math.sqrt(variance / rates.length),
  };
}

export type AgreementTrial = {
  readonly id: string;
  readonly judge: readonly JudgeAnswer[] | null;
};

export type QuestionAgreement = {
  readonly question: QuestionId;
  readonly matched: number;
  readonly total: number;
};

export type Mismatch = {
  readonly trial: string;
  readonly question: QuestionId;
  readonly human: string;
  readonly judge: string;
};

export type Agreement = {
  readonly trials: number;
  readonly questions: readonly QuestionAgreement[];
  readonly mismatches: readonly Mismatch[];
};

function normalize(answer: string): string {
  return answer.trim().toLowerCase().replaceAll('ё', 'е');
}

export function answersAgree(
  question: QuestionId,
  human: string,
  judge: string,
): boolean {
  if (question === 'J5') {
    const difference = Math.abs(Number(human) - Number(judge));
    return !Number.isNaN(difference) && difference <= 1;
  }
  return normalize(human) === normalize(judge);
}

export function latestLabels(
  labels: readonly HumanLabel[],
): readonly HumanLabel[] {
  const byKey = new Map<string, HumanLabel>();
  for (const label of labels) {
    const key = `${label.trial}\n${label.question}`;
    const current = byKey.get(key);
    if (current === undefined || current.labeled_at <= label.labeled_at) {
      byKey.set(key, label);
    }
  }
  return [...byKey.values()];
}

export function agreement(
  trials: readonly AgreementTrial[],
  labels: readonly HumanLabel[],
): Agreement {
  const judgeByTrial = new Map(trials.map((trial) => [trial.id, trial.judge]));
  const compared = latestLabels(labels).flatMap((label) => {
    if (!judgeByTrial.has(label.trial)) {
      return [];
    }
    const judge = judgeAnswer(
      judgeByTrial.get(label.trial) ?? null,
      label.question,
    );
    return judge === undefined ? [] : [{ label, judge }];
  });
  return {
    trials: new Set(compared.map(({ label }) => label.trial)).size,
    questions: questions.map((question) => {
      const asked = compared.filter(({ label }) => label.question === question);
      return {
        question,
        total: asked.length,
        matched: asked.filter(({ label, judge }) =>
          answersAgree(question, label.answer, judge),
        ).length,
      };
    }),
    mismatches: compared
      .filter(
        ({ label, judge }) =>
          !answersAgree(label.question, label.answer, judge),
      )
      .map(({ label, judge }) => ({
        trial: label.trial,
        question: label.question,
        human: label.answer,
        judge,
      })),
  };
}
