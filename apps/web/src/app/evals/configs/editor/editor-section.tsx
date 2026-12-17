import { Card, Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';

export function EditorSection({
  title,
  hint,
  children,
}: Readonly<{ title: string; hint: string; children: ReactNode }>): ReactNode {
  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="md">
        <Stack gap={4}>
          <Title order={3}>{title}</Title>
          <Text size="sm" c="dimmed">
            {hint}
          </Text>
        </Stack>
        {children}
      </Stack>
    </Card>
  );
}
