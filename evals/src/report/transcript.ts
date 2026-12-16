export type LogEntryKind = 'init' | 'text' | 'tool' | 'tool_result' | 'result';

export type LogEntry = {
  readonly kind: LogEntryKind;
  readonly title: string;
  readonly text: string;
};

const maxTextLength = 4000;
const maxResultLength = 1500;

export function clip(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }
  return `${text.slice(0, limit)}\n… обрезано, всего ${text.length} символов`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function resultText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .filter((value) => isRecord(value))
      .map((part) =>
        part['type'] === 'text'
          ? stringField(part, 'text')
          : `[${String(part['type'])}]`,
      )
      .join('\n');
  }
  return JSON.stringify(content ?? '');
}

function numberField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'number' ? String(value) : '—';
}

function contentEntries(block: Record<string, unknown>): LogEntry[] {
  switch (block['type']) {
    case 'text': {
      return [
        {
          kind: 'text',
          title: 'агент',
          text: clip(stringField(block, 'text'), maxTextLength),
        },
      ];
    }
    case 'tool_use': {
      return [
        {
          kind: 'tool',
          title: stringField(block, 'name'),
          text: clip(
            JSON.stringify(block['input'] ?? {}, null, 2),
            maxTextLength,
          ),
        },
      ];
    }
    case 'tool_result': {
      return [
        {
          kind: 'tool_result',
          title: block['is_error'] === true ? 'результат: ошибка' : 'результат',
          text: clip(resultText(block['content']), maxResultLength),
        },
      ];
    }
    default: {
      return [];
    }
  }
}

function messageEntries(event: Record<string, unknown>): LogEntry[] {
  const message = event['message'];
  if (!isRecord(message) || !Array.isArray(message['content'])) {
    return [];
  }
  return message['content']
    .filter((value) => isRecord(value))
    .flatMap((block) => contentEntries(block));
}

function resultEntry(event: Record<string, unknown>): LogEntry {
  const facts = [
    `ходов: ${numberField(event, 'num_turns')}`,
    `стоимость: $${numberField(event, 'total_cost_usd')}`,
    `время: ${typeof event['duration_ms'] === 'number' ? Math.round(event['duration_ms'] / 1000) : '—'} с`,
  ].join(' · ');
  return {
    kind: 'result',
    title: 'итог',
    text: `${facts}\n\n${clip(stringField(event, 'result'), maxTextLength)}`,
  };
}

function eventEntries(event: Record<string, unknown>): LogEntry[] {
  if (event['type'] === 'system' && event['subtype'] === 'init') {
    return [
      {
        kind: 'init',
        title: 'старт',
        text: `модель: ${stringField(event, 'model')}`,
      },
    ];
  }
  if (event['type'] === 'assistant' || event['type'] === 'user') {
    return messageEntries(event);
  }
  if (event['type'] === 'result') {
    return [resultEntry(event)];
  }
  return [];
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function compactTranscript(jsonl: string): readonly LogEntry[] {
  return jsonl
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => parseLine(line))
    .filter((value) => isRecord(value))
    .flatMap((event) => eventEntries(event));
}
