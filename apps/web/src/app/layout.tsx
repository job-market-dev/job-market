import '@mantine/core/styles.css';
import {
  ColorSchemeScript,
  MantineProvider,
  mantineHtmlProps,
} from '@mantine/core';
import type { Metadata } from 'next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { ReactNode } from 'react';

import { theme } from '@/theme';

export const metadata: Metadata = {
  title: 'job-market',
  description: 'Сбор и разбор вакансий под профиль',
};

type RootLayoutProps = Readonly<{
  children: ReactNode;
}>;

export default function RootLayout({ children }: RootLayoutProps): ReactNode {
  return (
    <html lang="ru" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript />
      </head>
      <body>
        <NuqsAdapter>
          <MantineProvider theme={theme}>{children}</MantineProvider>
        </NuqsAdapter>
      </body>
    </html>
  );
}
