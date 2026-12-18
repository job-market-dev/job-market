export type EvalTask = {
  readonly id: string;
  readonly issue: number;
  readonly title: string;
  readonly timeoutMinutes: number;
  readonly validated: boolean;
};

export type LayerFiles = {
  readonly agentsMd: readonly string[];
  readonly skills: readonly string[];
};
