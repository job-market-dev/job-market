'use client';

import { Button, Group, Text } from '@mantine/core';
import { useCallback, useState, useTransition } from 'react';
import type { ReactNode } from 'react';

import { archiveConfig } from './actions.ts';

export function ArchiveButton({ name }: Readonly<{ name: string }>): ReactNode {
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ask = useCallback(() => {
    setSure(true);
  }, []);
  const archive = useCallback(() => {
    startTransition(async () => {
      const state = await archiveConfig(name);
      if (state !== undefined) setError(state.error);
    });
  }, [name]);
  return (
    <Group gap="sm">
      {sure ? (
        <Button color="red" variant="light" onClick={archive} loading={pending}>
          Да, убрать {name} из списка
        </Button>
      ) : (
        <Button color="gray" variant="subtle" onClick={ask}>
          Убрать в архив
        </Button>
      )}
      {error === null ? null : (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
    </Group>
  );
}
