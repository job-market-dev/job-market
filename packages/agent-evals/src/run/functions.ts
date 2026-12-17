export function trialCount(run: {
  readonly tasks: readonly unknown[];
  readonly configs: readonly unknown[];
  readonly repeats: number;
}): number {
  return run.tasks.length * run.configs.length * run.repeats;
}
