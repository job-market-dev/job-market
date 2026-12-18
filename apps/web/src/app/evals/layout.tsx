import { Anchor, Button, Container, Group, Stack, Text } from '@mantine/core';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Эвалы агента — job-market',
};

export default function EvalsLayout({
  children,
}: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <Container component="main" size="xl" py="xl">
      <Stack gap="xl">
        <Group justify="space-between">
          <Group gap="lg">
            <Text fw={700} size="lg">
              Эвалы агента
            </Text>
            <Anchor href="/evals">Прогоны</Anchor>
            <Anchor href="/evals/configs">Конфиги</Anchor>
          </Group>
          <Button component="a" href="/evals/new">
            Новый прогон
          </Button>
        </Group>
        {children}
      </Stack>
    </Container>
  );
}
