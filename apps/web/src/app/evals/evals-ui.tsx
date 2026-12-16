import { Alert, Badge, Box } from '@mantine/core';
import type { ReactNode } from 'react';

import type { RunStatus } from './evals-model.ts';

const STATUS: Readonly<Record<RunStatus, { label: string; color: string }>> = {
  running: { label: 'идёт', color: 'yellow' },
  done: { label: 'готов', color: 'green' },
  cancelled: { label: 'остановлен', color: 'gray' },
  failed: { label: 'упал', color: 'red' },
};

export function RunStatusBadge({
  status,
}: Readonly<{ status: RunStatus }>): ReactNode {
  const { label, color } = STATUS[status];
  return (
    <Badge color={color} variant="light">
      {label}
    </Badge>
  );
}

export function LoadError({ what }: Readonly<{ what: string }>): ReactNode {
  return (
    <Alert color="red" title="Ошибка" role="alert">
      Не удалось загрузить {what}. Проверь, что в окружении задан
      GITHUB_DISPATCH_TOKEN.
    </Alert>
  );
}

const DATE_FORMAT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

export function formatDate(iso: string): string {
  return `${DATE_FORMAT.format(new Date(iso))} UTC`;
}

export function readId(value: string): number | undefined {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function DiffHtml({ html }: Readonly<{ html: string }>): ReactNode {
  return (
    // oxlint-disable-next-line react-perf/jsx-no-new-object-as-prop -- серверный компонент: рендерится один раз, перерисовок нет
    <Box dangerouslySetInnerHTML={{ __html: html }} />
  );
}
