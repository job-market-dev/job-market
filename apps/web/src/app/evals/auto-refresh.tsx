'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

const REFRESH_MS = 15_000;

export function AutoRefresh({
  active,
}: {
  readonly active: boolean;
}): ReactNode {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      router.refresh();
    }, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [active, router]);
  return null;
}
