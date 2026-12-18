'use client';

import {
  Button,
  Card,
  Group,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { useCallback, useState, useTransition } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

import { mainFileText } from '../actions.ts';

export type FileActions = Readonly<{
  setFile: (path: string, content: string | null) => void;
  keepFile: (path: string) => void;
}>;

const MODES = ['keep', 'replace', 'delete'] as const;

type Mode = (typeof MODES)[number];

function modeOf(content: string | null | undefined): Mode {
  if (content === undefined) return 'keep';
  return content === null ? 'delete' : 'replace';
}

function isMode(value: string): value is Mode {
  return MODES.some((mode) => mode === value);
}

function useMainText(path: string, setFile: FileActions['setFile']) {
  const [error, setError] = useState<string | null>(null);
  const [loading, startTransition] = useTransition();
  const load = useCallback(() => {
    setError(null);
    startTransition(async () => {
      const result = await mainFileText(path);
      if ('text' in result) setFile(path, result.text);
      else setError(result.error);
    });
  }, [path, setFile]);
  return { error, loading, load };
}

type FileOverrideProps = Readonly<{
  path: string;
  content: string | null | undefined;
  inMain: boolean;
  actions: FileActions;
}>;

export function FileOverride({
  path,
  content,
  inMain,
  actions,
}: FileOverrideProps): ReactNode {
  const { setFile, keepFile } = actions;
  const main = useMainText(path, setFile);
  const [modes] = useState(() => [
    { value: 'keep', label: inMain ? 'как в источнике' : 'не добавлять' },
    { value: 'replace', label: 'свой текст' },
    { value: 'delete', label: 'удалить' },
  ]);
  const setMode = useCallback(
    (value: string) => {
      if (!isMode(value)) return;
      if (value === 'keep') keepFile(path);
      else if (value === 'delete') setFile(path, null);
      else setFile(path, content ?? '');
    },
    [path, content, keepFile, setFile],
  );
  const setText = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      setFile(path, event.currentTarget.value);
    },
    [path, setFile],
  );
  return (
    <Card withBorder padding="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap">
          <Text ff="monospace" size="sm" fw={600}>
            {path}
          </Text>
          <SegmentedControl
            size="xs"
            data={modes}
            value={modeOf(content)}
            onChange={setMode}
          />
        </Group>
        {typeof content === 'string' ? (
          <>
            <Textarea
              value={content}
              onChange={setText}
              autosize
              minRows={6}
              maxRows={30}
            />
            <Group gap="sm">
              {inMain ? (
                <Button
                  size="xs"
                  variant="light"
                  onClick={main.load}
                  loading={main.loading}
                >
                  Взять текст из main
                </Button>
              ) : null}
              {main.error === null ? null : (
                <Text size="xs" c="red">
                  {main.error}
                </Text>
              )}
            </Group>
          </>
        ) : null}
      </Stack>
    </Card>
  );
}
