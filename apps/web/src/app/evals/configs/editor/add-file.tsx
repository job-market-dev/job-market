'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import { Button, Group, TextInput } from '@mantine/core';
import { useCallback, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

export function AddFile({
  label,
  placeholder,
  pathOf,
  onAdd,
}: Readonly<{
  label: string;
  placeholder: string;
  pathOf: (value: string) => string;
  onAdd: (path: string) => void;
}>): ReactNode {
  const [value, setValue] = useState('');
  const path = value.trim() === '' ? '' : pathOf(value.trim());
  const problem = path === '' ? undefined : AgentEvals.filePathProblem(path);
  const change = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setValue(event.currentTarget.value);
  }, []);
  const add = useCallback(() => {
    onAdd(path);
    setValue('');
  }, [onAdd, path]);
  return (
    <Group align="flex-end" gap="sm">
      <TextInput
        label={label}
        placeholder={placeholder}
        value={value}
        onChange={change}
        error={problem}
        w={420}
      />
      <Button
        variant="default"
        onClick={add}
        disabled={path === '' || problem !== undefined}
      >
        Добавить
      </Button>
    </Group>
  );
}
