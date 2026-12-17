import type { EvalRunStatus, EvalVerdict } from '@job-market/database/values';

export const VERDICT_LABELS: Readonly<Record<EvalVerdict, string>> = {
  passed: 'зачтена',
  failed: 'не зачтена',
  error: 'ошибка',
};

export const VERDICT_COLORS: Readonly<Record<EvalVerdict, string>> = {
  passed: 'teal',
  failed: 'red',
  error: 'gray',
};

export const RUN_STATUS_LABELS: Readonly<Record<EvalRunStatus, string>> = {
  queued: 'ждёт запуска',
  running: 'идёт',
  finished: 'закончен',
  failed: 'не начался',
};

export const RUN_STATUS_COLORS: Readonly<Record<EvalRunStatus, string>> = {
  queued: 'gray',
  running: 'blue',
  finished: 'teal',
  failed: 'red',
};

export function percent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)}%`;
}

export function percentPoints(delta: number): string {
  const points = Math.round(delta * 100);
  if (points === 0) return '±0 п.п.';
  return `${points > 0 ? '+' : '−'}${Math.abs(points)} п.п.`;
}

export function usd(value: number | null): string {
  return value === null ? '—' : `$${value.toFixed(2)}`;
}

export function minutes(seconds: number | null): string {
  if (seconds === null) return '—';
  const total = Math.floor(seconds / 60);
  return total < 1 ? 'меньше минуты' : `${total} мин`;
}

export function score(value: number | null): string {
  return value === null ? '—' : value.toFixed(1);
}

const DATE_FORMAT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

export function dateTime(date: Date | null): string {
  return date === null ? '—' : `${DATE_FORMAT.format(date)} UTC`;
}

export type Comparison = 'better' | 'worse' | 'same';

export function comparisonOf(
  rate: number | null,
  baseline: number | null,
  graded: number,
): Comparison {
  if (rate === null || baseline === null || graded === 0) return 'same';
  const delta = rate - baseline;
  if (Math.abs(delta) * graded <= 1) return 'same';
  return delta > 0 ? 'better' : 'worse';
}
