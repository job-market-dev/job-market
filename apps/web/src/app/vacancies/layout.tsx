import { Container } from '@mantine/core';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Вакансии — job-market',
};

export default function VacanciesLayout({
  children,
}: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <Container component="main" size="xl" py="xl">
      {children}
    </Container>
  );
}
