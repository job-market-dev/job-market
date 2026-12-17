'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import { Radio, RadioGroup, Stack } from '@mantine/core';
import { useCallback } from 'react';
import type { ReactNode } from 'react';

const SOURCE_LABELS: Readonly<Record<AgentEvals.LayerSource, string>> = {
  main: 'Из main — как в проекте сейчас',
  base: 'Как было в коммите задачи',
  none: 'Убрать полностью',
};

function sourceOf(value: string): AgentEvals.LayerSource | undefined {
  return AgentEvals.LAYER_SOURCES.find((source) => source === value);
}

export function LayerSourcePicker({
  label,
  value,
  onChange,
}: Readonly<{
  label: string;
  value: AgentEvals.LayerSource;
  onChange: (source: AgentEvals.LayerSource) => void;
}>): ReactNode {
  const change = useCallback(
    (next: string) => {
      const source = sourceOf(next);
      if (source !== undefined) onChange(source);
    },
    [onChange],
  );
  return (
    <RadioGroup label={label} value={value} onChange={change}>
      <Stack gap="xs" mt="xs">
        {AgentEvals.LAYER_SOURCES.map((source) => (
          <Radio key={source} value={source} label={SOURCE_LABELS[source]} />
        ))}
      </Stack>
    </RadioGroup>
  );
}
