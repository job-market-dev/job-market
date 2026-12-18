'use client';

import '@git-diff-view/react/styles/diff-view-pure.css';
import { generateDiffFile } from '@git-diff-view/file';
import { DiffModeEnum, DiffView } from '@git-diff-view/react';
import { Text } from '@mantine/core';
import { useMemo } from 'react';
import type { ReactNode } from 'react';

export function TextDiff({
  before,
  after,
  beforeLabel,
  afterLabel,
}: Readonly<{
  before: string;
  after: string;
  beforeLabel: string;
  afterLabel: string;
}>): ReactNode {
  const file = useMemo(() => {
    if (before === after) return null;
    const diff = generateDiffFile(
      beforeLabel,
      before,
      afterLabel,
      after,
      'markdown',
      'markdown',
    );
    diff.initTheme('light');
    diff.init();
    diff.buildSplitDiffLines();
    return diff;
  }, [before, after, beforeLabel, afterLabel]);
  if (file === null) return <Text c="dimmed">Настройки совпадают.</Text>;
  return (
    <DiffView
      diffFile={file}
      diffViewMode={DiffModeEnum.Split}
      diffViewWrap
      diffViewHighlight={false}
      diffViewTheme="light"
      diffViewFontSize={13}
    />
  );
}
