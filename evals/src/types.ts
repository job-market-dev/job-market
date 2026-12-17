export type Source = 'main' | 'base' | 'none';

export type QuestionId = 'J1' | 'J2' | 'J3' | 'J4' | 'J5' | 'L';

export const questions: readonly QuestionId[] = [
  'J1',
  'J2',
  'J3',
  'J4',
  'J5',
  'L',
];

export type JudgeVote = {
  readonly answer: string;
  readonly reason: string;
};

export type JudgeAnswer = {
  readonly question: QuestionId;
  readonly answer: string;
  readonly reason: string;
  readonly unsure: boolean;
  readonly votes: readonly JudgeVote[];
  readonly rubric_version: string;
};

export type TestSummary = {
  readonly ok: boolean;
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
};

export type CheckStatus = 'ok' | 'fail' | 'missing';

export type EffectFinding = {
  readonly file: string;
  readonly rule: string;
  readonly line: number;
};

export type Checks = {
  readonly types: CheckStatus;
  readonly lint: CheckStatus;
  readonly effect_patterns_new: number;
  readonly effect_patterns_new_findings: readonly EffectFinding[];
};

export type AgentStatus = 'done' | 'blocked' | 'timeout' | 'error';

export type Verdict = 'passed' | 'failed' | 'error';

export type LayerFile = {
  readonly path: string;
  readonly content: string | null;
};

export type ConfigSettings = {
  readonly model: string;
  readonly effort: string | null;
  readonly prompt: string;
  readonly append_system_prompt: string | null;
  readonly agents_md_root: Source;
  readonly agents_md_packages: Source;
  readonly skills: Source;
  readonly skills_disabled: readonly string[];
  readonly files: readonly LayerFile[];
  readonly allowed_tools: readonly string[];
  readonly disallowed_tools: readonly string[];
};

export type ConfigSnapshot = {
  readonly name: string;
  readonly description: string;
  readonly settings: ConfigSettings;
};

export type TrialResult = {
  readonly run_id: string;
  readonly task: string;
  readonly config: string;
  readonly repeat: number;
  readonly issue: number;
  readonly title: string;
  readonly base_sha: string;
  readonly reference_sha: string;
  readonly config_snapshot: ConfigSnapshot;
  readonly model: string | null;
  readonly cli_version: string | null;
  readonly agent_status: AgentStatus;
  readonly agent_reason: string | null;
  readonly num_turns: number | null;
  readonly cost_usd: number | null;
  readonly duration_s: number;
  readonly hidden_tests: TestSummary | null;
  readonly p2p: TestSummary | null;
  readonly checks: Checks | null;
  readonly layer_conflicts: readonly string[];
  readonly answer_search_hits: readonly string[];
  readonly judge: readonly JudgeAnswer[] | null;
  readonly verdict: Verdict;
  readonly flags: readonly string[];
  readonly job_url: string | null;
};

export type HumanLabel = {
  readonly trial: string;
  readonly question: QuestionId;
  readonly answer: string;
  readonly comment?: string;
  readonly labeled_at: string;
};
