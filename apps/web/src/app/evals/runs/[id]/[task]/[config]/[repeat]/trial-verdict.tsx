import {
  Button,
  Group,
  Paper,
  SimpleGrid,
  Text,
  ThemeIcon,
} from '@mantine/core';
import type { ReactNode } from 'react';

import { EVALS_REPO_URL } from '../../../../../evals-links.ts';
import type { EvalResult } from '../../../../../evals-model.ts';
import { checksOf } from '../../../../../evals-stats.ts';

const CHECK_COLUMNS = { base: 1, sm: 2 };

export function TrialVerdict({
  result,
}: Readonly<{ result: EvalResult }>): ReactNode {
  if (result.verdict === 'error')
    return (
      <Paper withBorder p="md" radius="md" bg="gray.0">
        <Text fw={700}>
          Ошибка запуска: попытка не дошла до конца и в зачёт не идёт.
        </Text>
        <Text size="sm">
          {[result.agent_reason, ...result.flags]
            .filter((item) => item !== null && item !== '')
            .join(', ')}
        </Text>
      </Paper>
    );
  const checks = checksOf(result);
  const fails = checks.filter((check) => !check.ok);
  const passed = fails.length === 0;
  return (
    <Paper withBorder p="md" radius="md" bg={passed ? 'green.0' : 'red.0'}>
      <Text fw={700} size="lg">
        {passed
          ? `Зачтена: выполнены все ${checks.length} условий.`
          : `Не зачтена: не выполнено ${fails.length} из ${checks.length} условий.`}
      </Text>
      {!passed && (
        <Text size="sm" mb="sm">
          Причина: {fails.map((check) => check.short).join(', ')}. Подробности —
          во вкладках ниже.
        </Text>
      )}
      <SimpleGrid cols={CHECK_COLUMNS} spacing="xs" verticalSpacing="xs">
        {checks.map((check) => (
          <Group key={check.id} gap="xs" wrap="nowrap">
            <ThemeIcon size="sm" radius="xl" color={check.ok ? 'green' : 'red'}>
              <Text size="xs" fw={700}>
                {check.ok ? '✓' : '✕'}
              </Text>
            </ThemeIcon>
            <Text size="sm" flex={1}>
              {check.label}
            </Text>
            <Text size="xs" c="dimmed">
              {check.value}
            </Text>
          </Group>
        ))}
      </SimpleGrid>
    </Paper>
  );
}

function LinkButton({
  href,
  children,
  variant = 'default',
}: Readonly<{
  href: string;
  children: ReactNode;
  variant?: string;
}>): ReactNode {
  return (
    <Button
      size="xs"
      variant={variant}
      component="a"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </Button>
  );
}

export function CodeLinks({
  result,
  sha,
}: Readonly<{ result: EvalResult; sha: string | null }>): ReactNode {
  return (
    <Group gap="xs">
      <Text size="sm" c="dimmed">
        Код на GitHub:
      </Text>
      {sha !== null && (
        <LinkButton
          variant="light"
          href={`${EVALS_REPO_URL}/compare/${result.base_sha}...${sha}`}
        >
          Изменения агента
        </LinkButton>
      )}
      <LinkButton
        href={`${EVALS_REPO_URL}/compare/${result.base_sha}...${result.reference_sha}`}
      >
        Эталон (смерженный PR)
      </LinkButton>
      <LinkButton href={`${EVALS_REPO_URL}/issues/${result.issue}`}>
        Задача #{result.issue}
      </LinkButton>
      {sha !== null && (
        <LinkButton variant="subtle" href={`${EVALS_REPO_URL}/tree/${sha}`}>
          Весь код после агента
        </LinkButton>
      )}
    </Group>
  );
}
