import { Alert, Group, Stack, Text, Title } from '@mantine/core';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { LoadError } from '../../evals-errors.tsx';
import { TextDiff } from '../../text-diff.tsx';
import { ArchiveButton } from '../config-archive.tsx';
import { CompareSelect } from '../config-compare.tsx';
import { loadConfigPage } from '../config-data.ts';
import { ConfigEditor } from '../editor/config-editor.tsx';

export const dynamic = 'force-dynamic';

type ConfigPageProps = Readonly<{
  params: Promise<{ name: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function EvalConfigPage({
  params,
  searchParams,
}: ConfigPageProps): Promise<ReactNode> {
  const name = decodeURIComponent((await params).name);
  const loaded = await loadConfigPage(name, searchParams);
  if (loaded instanceof Error) return <LoadError what="конфиг" />;
  const { config, names, layer, filesError, comparison } = loaded;
  if (config === null) notFound();
  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <Stack gap="xs">
          <Title order={1}>Конфиг {config.name}</Title>
          <Text c="dimmed">
            {config.basedOn === null
              ? 'Свой конфиг.'
              : `Сделан из ${config.basedOn}.`}{' '}
            Прошлые прогоны хранят свою копию: правка влияет только на новые.
          </Text>
        </Stack>
        <ArchiveButton name={config.name} />
      </Group>
      <Stack gap="sm">
        <CompareSelect names={names} current={config.name} />
        {comparison === null ? null : (
          <TextDiff
            before={comparison.before}
            after={comparison.after}
            beforeLabel={comparison.name}
            afterLabel={config.name}
          />
        )}
      </Stack>
      {filesError ? (
        <Alert color="yellow">
          Не удалось прочитать список AGENTS.md и skills из main: видны только
          свои файлы конфига.
        </Alert>
      ) : null}
      <ConfigEditor
        key={config.updatedAt.toISOString()}
        mode="update"
        name={config.name}
        description={config.description}
        basedOn={config.basedOn}
        settings={config.settings}
        layer={layer}
      />
    </Stack>
  );
}
