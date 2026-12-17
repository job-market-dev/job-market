'use client';

import { Tabs, TabsList, TabsTab } from '@mantine/core';
import { useQueryStates } from 'nuqs';
import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { TRIAL_TABS, trialParsers } from './trial-url.ts';
import type { TrialTab } from './trial-url.ts';

const TAB_LABELS: Readonly<Record<TrialTab, string>> = {
  diff: 'Дифф',
  judge: 'Судья',
  checks: 'Тесты и проверки',
  log: 'Лог агента',
  task: 'Задача',
  config: 'Конфиг',
};

function isTrialTab(value: string | null): value is TrialTab {
  return TRIAL_TABS.some((tab) => tab === value);
}

export function TrialTabs({
  children,
}: Readonly<{ children: ReactNode }>): ReactNode {
  const [params, setParams] = useQueryStates(trialParsers);
  const select = useCallback(
    (value: string | null) => {
      if (isTrialTab(value))
        void setParams({ tab: value === 'diff' ? null : value });
    },
    [setParams],
  );
  return (
    <Tabs value={params.tab} onChange={select} keepMounted={false}>
      <TabsList mb="md">
        {TRIAL_TABS.map((tab) => (
          <TabsTab key={tab} value={tab}>
            {TAB_LABELS[tab]}
          </TabsTab>
        ))}
      </TabsList>
      {children}
    </Tabs>
  );
}
