import { Anchor, Container, Group, Stack, Text } from '@mantine/core';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Эвалы агента — job-market',
};

const LINKS = [
  { href: '/evals', label: 'Прогоны' },
  { href: '/evals/new', label: 'Новый прогон' },
  { href: '/evals/configs', label: 'Конфиги' },
] as const;

export default function EvalsLayout({
  children,
}: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <Container component="main" size="xl" py="xl">
      <Stack gap="lg">
        <Group gap="lg">
          <Text fw={700}>Эвалы агента</Text>
          {LINKS.map((link) => (
            <Anchor key={link.href} href={link.href}>
              {link.label}
            </Anchor>
          ))}
        </Group>
        {children}
      </Stack>
    </Container>
  );
}
