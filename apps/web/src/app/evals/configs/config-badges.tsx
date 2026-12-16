import { Badge, Group } from '@mantine/core';
import type { ReactNode } from 'react';

import type { EvalConfig } from '../evals-configs.ts';
import { SOURCE_LABEL } from '../evals-forms.ts';

export function ConfigBadges({
  config,
}: Readonly<{ config: EvalConfig }>): ReactNode {
  return (
    <Group gap="xs">
      <Badge variant="light">{config.model}</Badge>
      {config.effort !== null && (
        <Badge variant="light" color="grape">
          effort {config.effort}
        </Badge>
      )}
      <Badge
        variant="light"
        color={config.agentsMdRoot === 'none' ? 'gray' : 'teal'}
      >
        AGENTS.md: {SOURCE_LABEL[config.agentsMdRoot]}
      </Badge>
      <Badge variant="light" color={config.skills === 'none' ? 'gray' : 'teal'}>
        skills: {SOURCE_LABEL[config.skills]}
      </Badge>
    </Group>
  );
}
