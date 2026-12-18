'use client';

import { useQueryStates } from 'nuqs';
import { useTransition } from 'react';

import { trialParsers } from './trial-url.ts';

export function useDiffParams() {
  const [pending, startTransition] = useTransition();
  const [params, setParams] = useQueryStates(trialParsers, {
    shallow: false,
    startTransition,
  });
  return { pending, params, setParams };
}

type DiffState = ReturnType<typeof useDiffParams>;

export type DiffParams = DiffState['params'];

export type SetDiffParams = DiffState['setParams'];
