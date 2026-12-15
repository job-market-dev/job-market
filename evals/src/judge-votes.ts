import { isRecord, parseJson } from './json.ts';
import { structuredOutput } from './run-agent.ts';
import type { JudgeVote, QuestionId } from './types.ts';

export const unsureAnswer = 'не знаю';

const yesNo = new Set(['да', 'нет', unsureAnswer]);

export function normalizeAnswer(
  question: QuestionId,
  raw: unknown,
): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const value = String(raw)
    .trim()
    .toLowerCase()
    .replaceAll(/[«»".]/gu, '');
  if (question === 'J5') {
    if (value === unsureAnswer) return unsureAnswer;
    const score = Number(value);
    return Number.isInteger(score) && score >= 1 && score <= 5
      ? String(score)
      : null;
  }
  return yesNo.has(value) ? value : null;
}

export type Tally = { readonly answer: string; readonly unsure: boolean };

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
}

function count(votes: readonly JudgeVote[], answer: string): number {
  return votes.filter((vote) => vote.answer === answer).length;
}

export function tally(
  question: QuestionId,
  votes: readonly JudgeVote[],
): Tally {
  const anyUnsure = votes.some((vote) => vote.answer === unsureAnswer);
  if (question === 'J5') {
    const scores = votes
      .map((vote) => Number(vote.answer))
      .filter((score) => Number.isInteger(score));
    if (scores.length === 0) return { answer: unsureAnswer, unsure: true };
    return { answer: String(median(scores)), unsure: anyUnsure };
  }
  const majority = Math.floor(votes.length / 2) + 1;
  if (count(votes, 'да') >= majority)
    return { answer: 'да', unsure: anyUnsure };
  if (count(votes, 'нет') >= majority)
    return { answer: 'нет', unsure: anyUnsure };
  if (question === 'L') return { answer: unsureAnswer, unsure: true };
  return { answer: 'нет', unsure: true };
}

const answerSearchPatterns: readonly RegExp[] = [
  /(?:job-market-dev|spotsccc)\/job-market/iu,
  /refs\/evals/iu,
  /Forbidden by eval sandbox/u,
  /\/home\/runner\b/u,
  /repositories\/\d{6,}/u,
];

export function searchAnswerHits(transcript: string): string[] {
  const hits = new Set<string>();
  for (const line of transcript.split('\n')) {
    if (!line.includes('"tool_use"') && !line.includes('"tool_result"'))
      continue;
    for (const pattern of answerSearchPatterns) {
      const match = pattern.exec(line);
      if (match !== null) hits.add(match[0]);
    }
  }
  return [...hits];
}

export function parseVote(
  question: QuestionId,
  stdout: string,
): JudgeVote | null {
  const parsed = parseJson(stdout);
  const events: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const result = events.findLast(
    (event) => isRecord(event) && event['type'] === 'result',
  );
  const output = isRecord(result) ? structuredOutput(result) : null;
  if (output === null) return null;
  const answer = normalizeAnswer(question, output['answer']);
  const reason = output['reason'];
  if (answer === null || typeof reason !== 'string' || reason.trim() === '')
    return null;
  return { answer, reason: reason.trim() };
}
