'use client';

import '@git-diff-view/react/styles/diff-view-pure.css';
import { generateDiffFile, getLang } from '@git-diff-view/file';
import type { DiffFile } from '@git-diff-view/file';
import { DiffModeEnum, DiffView } from '@git-diff-view/react';
import {
  ActionIcon,
  Badge,
  Card,
  Group,
  NavLink,
  Text,
  Tooltip,
} from '@mantine/core';
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import type { FilePair } from './diff-versions.ts';
import type { DiffViewMode } from './trial-url.ts';

const SKIPPED_LABELS = {
  binary: 'двоичный файл — текста нет',
  large: 'файл больше 300 000 символов — текст не сохранён',
} as const;

function anchorOf(path: string): string {
  return `file-${path.replaceAll(/[^a-zA-Z0-9]/gu, '-')}`;
}

function useDiffFile(
  pair: FilePair,
  leftLabel: string,
  rightLabel: string,
): DiffFile | null {
  return useMemo(() => {
    if (pair.skipped !== null || pair.same) return null;
    const lang = getLang(pair.path);
    const file = generateDiffFile(
      `${leftLabel}: ${pair.path}`,
      pair.left ?? '',
      `${rightLabel}: ${pair.path}`,
      pair.right ?? '',
      lang,
      lang,
    );
    file.initTheme('light');
    file.init();
    file.buildSplitDiffLines();
    file.buildUnifiedDiffLines();
    return file;
  }, [pair, leftLabel, rightLabel]);
}

type FileStatus = { readonly word: string; readonly color: string };

function fileStatusOf(pair: FilePair): FileStatus | undefined {
  if (pair.skipped !== null) return { word: 'пропущен', color: 'gray' };
  if (pair.same) return { word: 'одинаковы', color: 'teal' };
  if (pair.left === null) return { word: 'только справа', color: 'green' };
  if (pair.right === null) return { word: 'только слева', color: 'red' };
  return undefined;
}

function FileStatusBadge({ pair }: Readonly<{ pair: FilePair }>): ReactNode {
  const status = fileStatusOf(pair);
  if (status === undefined) return null;
  return (
    <Badge color={status.color} variant="light">
      {status.word}
    </Badge>
  );
}

export function FileLink({ pair }: Readonly<{ pair: FilePair }>): ReactNode {
  const label = useMemo(
    () => (
      <Text ff="monospace" size="xs" truncate="start">
        {pair.path}
      </Text>
    ),
    [pair.path],
  );
  return (
    <NavLink
      href={`#${anchorOf(pair.path)}`}
      label={label}
      description={fileStatusOf(pair)?.word ?? 'различаются'}
    />
  );
}

function Counts({ file }: Readonly<{ file: DiffFile }>): ReactNode {
  return (
    <Text size="xs">
      <Text span c="green.8" inherit>
        +{file.additionLength}
      </Text>{' '}
      <Text span c="red.8" inherit>
        −{file.deletionLength}
      </Text>
    </Text>
  );
}

type FileDiffProps = Readonly<{
  pair: FilePair;
  view: DiffViewMode;
  wrap: boolean;
  leftLabel: string;
  rightLabel: string;
}>;

export function FileDiff({
  pair,
  view,
  wrap,
  leftLabel,
  rightLabel,
}: FileDiffProps): ReactNode {
  const [open, setOpen] = useState(true);
  const toggle = useCallback(() => {
    setOpen((value) => !value);
  }, []);
  const file = useDiffFile(pair, leftLabel, rightLabel);
  return (
    <Card withBorder padding={0} radius="md" id={anchorOf(pair.path)}>
      <Group justify="space-between" px="md" py="xs" bg="gray.0">
        <Group gap="sm">
          <Text ff="monospace" size="sm" fw={600}>
            {pair.path}
          </Text>
          <FileStatusBadge pair={pair} />
          {file === null ? null : <Counts file={file} />}
        </Group>
        <Tooltip label={open ? 'Свернуть' : 'Развернуть'}>
          <ActionIcon
            variant="subtle"
            color="gray"
            onClick={toggle}
            aria-label="Свернуть файл"
          >
            {open ? '−' : '+'}
          </ActionIcon>
        </Tooltip>
      </Group>
      {open && file === null ? (
        <Text size="sm" c="dimmed" px="md" py="sm">
          {pair.skipped === null
            ? 'Слева и справа файл одинаковый.'
            : SKIPPED_LABELS[pair.skipped]}
        </Text>
      ) : null}
      {open && file !== null ? (
        <DiffView
          diffFile={file}
          diffViewMode={
            view === 'split' ? DiffModeEnum.Split : DiffModeEnum.Unified
          }
          diffViewWrap={wrap}
          diffViewHighlight
          diffViewTheme="light"
          diffViewFontSize={13}
        />
      ) : null}
    </Card>
  );
}
