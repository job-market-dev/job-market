'use client';

import { Anchor, Grid, GridCol, ScrollArea, Stack, Text } from '@mantine/core';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { FileDiff, FileLink } from './diff-file.tsx';
import { DiffToolbar } from './diff-toolbar.tsx';
import type { FilePair, VersionOption } from './diff-versions.ts';
import { useDiffParams } from './use-diff-params.ts';

const NAV_SPAN = { base: 12, lg: 3 };

const FILES_SPAN = { base: 12, lg: 9 };

function labelOf(versions: readonly VersionOption[], value: string): string {
  return versions.find((version) => version.value === value)?.label ?? value;
}

type DiffPanelProps = Readonly<{
  versions: readonly VersionOption[];
  left: string;
  right: string;
  pairs: readonly FilePair[];
}>;

export function DiffPanel({
  versions,
  left,
  right,
  pairs,
}: DiffPanelProps): ReactNode {
  const { pending, params, setParams } = useDiffParams();
  const [wrap, setWrap] = useState(true);
  const changed = useMemo(() => pairs.filter((pair) => !pair.same), [pairs]);
  const shown = params.same ? pairs : changed;
  const leftLabel = labelOf(versions, left);
  const rightLabel = labelOf(versions, right);
  return (
    <Stack gap="md" opacity={pending ? 0.6 : 1}>
      <DiffToolbar
        versions={versions}
        left={left}
        right={right}
        params={params}
        setParams={setParams}
        wrap={wrap}
        setWrap={setWrap}
      />
      <Text size="sm" c="dimmed">
        Файлов, которые поменял хоть один из двух: {pairs.length}, из них
        различаются: {changed.length}. Серые строки между блоками раскрывают
        скрытый контекст.
      </Text>
      {shown.length === 0 ? (
        <Text c="dimmed">
          {pairs.length === 0
            ? 'Ни слева, ни справа никто не менял файлов.'
            : 'Все файлы слева и справа одинаковые.'}
        </Text>
      ) : (
        <Grid gap="md">
          <GridCol span={NAV_SPAN}>
            <ScrollArea.Autosize mah="80vh" type="auto">
              <Stack gap={0}>
                {shown.map((pair) => (
                  <FileLink key={pair.path} pair={pair} />
                ))}
              </Stack>
            </ScrollArea.Autosize>
          </GridCol>
          <GridCol span={FILES_SPAN}>
            <Stack gap="md">
              {shown.map((pair) => (
                <FileDiff
                  key={`${left}:${right}:${pair.path}`}
                  pair={pair}
                  view={params.view}
                  wrap={wrap}
                  leftLabel={leftLabel}
                  rightLabel={rightLabel}
                />
              ))}
            </Stack>
          </GridCol>
        </Grid>
      )}
      <Anchor href="#top" size="sm">
        Наверх
      </Anchor>
    </Stack>
  );
}
