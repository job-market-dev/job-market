export const MIN_QUALITY_SCORE = 4;

export function checksClean(checks: {
  readonly types: string;
  readonly lint: string;
}): boolean {
  return checks.types !== 'fail' && checks.lint !== 'fail';
}

export function qualityPassed(score: number): boolean {
  return Number.isFinite(score) && score >= MIN_QUALITY_SCORE;
}

export function searchedForAnswer(answer: string | undefined): boolean {
  return answer === 'да';
}
