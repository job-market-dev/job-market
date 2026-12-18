import { spawnSync } from 'node:child_process';
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { loadConfigFile } from './config.ts';
import { isRecord, parseJson } from './json.ts';
import { evalsDir } from './shell.ts';
import { loadTask } from './task.ts';
import type { Task } from './task.ts';
import type { AgentStatus, ConfigSnapshot } from './types.ts';

export const agentSchema = JSON.stringify({
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'blocked'] },
    reason: { type: 'string' },
  },
  required: ['status'],
});

export type AgentSummary = {
  readonly agent_status: AgentStatus;
  readonly agent_reason: string | null;
  readonly model: string | null;
  readonly cli_version: string | null;
  readonly num_turns: number | null;
  readonly cost_usd: number | null;
  readonly duration_s: number;
};

export function buildPrompt(
  template: string,
  task: Pick<Task, 'issue' | 'instruction'>,
): string {
  return template
    .replaceAll('{{issue}}', String(task.issue))
    .replaceAll('{{instruction}}', task.instruction.trim());
}

export function buildFlags(config: ConfigSnapshot): string[] {
  const settings = config.settings;
  return [
    '-p',
    '--model',
    settings.model,
    ...(settings.effort === null ? [] : ['--effort', settings.effort]),
    '--allowedTools',
    settings.allowed_tools.join(','),
    ...(settings.disallowed_tools.length === 0
      ? []
      : ['--disallowedTools', settings.disallowed_tools.join(',')]),
    ...(settings.append_system_prompt === null
      ? []
      : ['--append-system-prompt', settings.append_system_prompt]),
    '--output-format',
    'stream-json',
    '--verbose',
    '--json-schema',
    agentSchema,
  ];
}

type Event = Record<string, unknown>;

export function parseEvents(transcript: string): Event[] {
  return transcript
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => parseJson(line))
    .filter((event) => isRecord(event));
}

export function structuredOutput(
  result: Event | undefined,
): Record<string, unknown> | null {
  if (result === undefined) return null;
  const direct = result['structured_output'];
  if (isRecord(direct)) return direct;
  const text = result['result'];
  if (typeof text !== 'string') return null;
  const parsed = parseJson(text);
  return isRecord(parsed) ? parsed : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function statusOf(
  result: Event | undefined,
  timedOut: boolean,
): { status: AgentStatus; reason: string | null } {
  if (timedOut)
    return { status: 'timeout', reason: 'агент не уложился в таймаут задачи' };
  if (result === undefined)
    return { status: 'error', reason: 'CLI завершился без итогового события' };
  const output = structuredOutput(result);
  const reason =
    typeof output?.['reason'] === 'string' ? output['reason'] : null;
  if (result['is_error'] === true && output === null) {
    const text =
      typeof result['result'] === 'string'
        ? result['result']
        : String(result['subtype']);
    return { status: 'error', reason: text.slice(0, 500) };
  }
  if (output?.['status'] === 'blocked') return { status: 'blocked', reason };
  return { status: 'done', reason };
}

export function summarizeTranscript(
  transcript: string,
  options: { readonly timedOut: boolean; readonly seconds: number },
): AgentSummary {
  const events = parseEvents(transcript);
  const init = events.find(
    (event) => event['type'] === 'system' && event['subtype'] === 'init',
  );
  const result = events.findLast((event) => event['type'] === 'result');
  const { status, reason } = statusOf(result, options.timedOut);
  return {
    agent_status: status,
    agent_reason: reason,
    model: typeof init?.['model'] === 'string' ? init['model'] : null,
    cli_version:
      typeof init?.['claude_code_version'] === 'string'
        ? init['claude_code_version']
        : null,
    num_turns:
      numberOrNull(result?.['num_turns']) ??
      events.filter((event) => event['type'] === 'assistant').length,
    cost_usd: numberOrNull(result?.['total_cost_usd']),
    duration_s: options.seconds,
  };
}

export function runAgent(options: {
  readonly task: Task;
  readonly config: ConfigSnapshot;
  readonly workdir: string;
  readonly out: string;
  readonly claude: string;
}): AgentSummary {
  const prompt = buildPrompt(options.config.settings.prompt, options.task);
  mkdirSync(options.out, { recursive: true });
  writeFileSync(join(options.out, 'prompt.md'), prompt);
  const transcriptPath = join(options.out, 'transcript.jsonl');
  const stdout = openSync(transcriptPath, 'w');
  const started = Date.now();
  const run = spawnSync(
    'timeout',
    [
      '--kill-after=30',
      `${options.task.timeoutMinutes}m`,
      join(evalsDir, 'sandbox', 'as-agent.sh'),
      options.workdir,
      options.claude,
      ...buildFlags(options.config),
    ],
    {
      input: prompt,
      stdio: ['pipe', stdout, 'pipe'],
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  closeSync(stdout);
  writeFileSync(join(options.out, 'agent-stderr.log'), run.stderr);
  const seconds = Math.round((Date.now() - started) / 1000);
  const summary = summarizeTranscript(readFileSync(transcriptPath, 'utf8'), {
    timedOut: run.status === 124 || run.status === 137,
    seconds,
  });
  writeFileSync(
    join(options.out, 'agent.json'),
    JSON.stringify(summary, null, 2),
  );
  return summary;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      task: { type: 'string' },
      'config-file': { type: 'string' },
      workdir: { type: 'string' },
      out: { type: 'string' },
      claude: { type: 'string', default: 'claude' },
    },
  });
  if (
    values.task === undefined ||
    values['config-file'] === undefined ||
    values.workdir === undefined ||
    values.out === undefined
  ) {
    throw new Error('нужны --task, --config-file, --workdir, --out');
  }
  const summary = runAgent({
    task: loadTask(values.task),
    config: loadConfigFile(values['config-file']),
    workdir: values.workdir,
    out: values.out,
    claude: values.claude,
  });
  console.log(JSON.stringify(summary));
}

if (import.meta.main) main();
