import { Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';

import { LoadError } from '../../evals-errors.tsx';
import { loadNewConfigPage } from '../config-data.ts';
import { ConfigEditor } from '../editor/config-editor.tsx';

export const dynamic = 'force-dynamic';

type NewConfigPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function NewEvalConfigPage({
  searchParams,
}: NewConfigPageProps): Promise<ReactNode> {
  const loaded = await loadNewConfigPage(searchParams);
  if (loaded instanceof Error) return <LoadError what="конфиг-образец" />;
  const { config, layer } = loaded;
  if (config === null)
    return <LoadError what="конфиг, с которого делается копия" />;
  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Title order={1}>Новый конфиг</Title>
        <Text c="dimmed">
          Копия {config.name}: поменяйте то, что хотите проверить, и дайте
          понятное имя.
        </Text>
      </Stack>
      <ConfigEditor
        mode="create"
        name={`${config.name}-copy`}
        description={config.description}
        basedOn={config.name}
        settings={config.settings}
        layer={layer}
      />
    </Stack>
  );
}
