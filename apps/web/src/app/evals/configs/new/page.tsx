import { Anchor, Breadcrumbs, Stack, Text, Title } from '@mantine/core';
import { Effect } from 'effect';
import type { ReactNode } from 'react';

import { EvalConfigs, type EvalConfig } from '../../evals-configs.ts';
import { runEvals } from '../../evals-runtime.ts';
import { LoadError } from '../../evals-ui.tsx';
import { ConfigForm, type ConfigDraft } from './config-form.tsx';

export const dynamic = 'force-dynamic';

type NewConfigPageProps = Readonly<{
  searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}>;

const DEFAULT_SOURCE = 'current';

function draftOf(config: EvalConfig): ConfigDraft {
  return {
    name: `${config.name}-copy`,
    description: config.description,
    model: config.model,
    effort: config.effort ?? '',
    agentsMdRoot: config.agentsMdRoot,
    agentsMdPackages: config.agentsMdPackages,
    skills: config.skills,
    allowedTools: config.allowedTools.join('\n'),
    prompt: config.prompt,
    basedOn: config.name,
  };
}

const loadSourceConfig = Effect.fn('loadSourceConfig')(function* (
  name: string,
) {
  const evalConfigs = yield* EvalConfigs;
  return yield* evalConfigs.byName(name);
});

export default async function NewEvalConfigPage({
  searchParams,
}: NewConfigPageProps): Promise<ReactNode> {
  const from = (await searchParams)['from'];
  const source = typeof from === 'string' ? from : DEFAULT_SOURCE;
  const config = await runEvals(loadSourceConfig(source), 'New eval config', {
    from: source,
  });
  return (
    <Stack gap="md">
      <Breadcrumbs>
        <Anchor href="/evals/configs">Конфиги</Anchor>
        <Text>Новый конфиг</Text>
      </Breadcrumbs>
      <Title order={1}>Новый конфиг</Title>
      {config instanceof Error || config === undefined ? (
        <LoadError what={`конфиг ${source}, с которого делаем копию`} />
      ) : (
        <>
          <Text size="sm" c="dimmed" maw="var(--mantine-breakpoint-md)">
            Копия конфига {config.name}: поменяй то, что хочешь проверить.
            Отличия от него будут видны на странице нового конфига.
          </Text>
          <ConfigForm draft={draftOf(config)} />
        </>
      )}
    </Stack>
  );
}
