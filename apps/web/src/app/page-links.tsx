'use client';

import { Pagination } from '@mantine/core';
import { usePathname } from 'next/navigation';
import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { serializePage } from './page-href.ts';

type PageLinksProps = Readonly<{
  page: number;
  total: number;
  query: string;
}>;

type Control = 'first' | 'previous' | 'next' | 'last';

export function PageLinks({ page, total, query }: PageLinksProps): ReactNode {
  const pathname = usePathname();
  const href = useCallback(
    (target: number): string =>
      serializePage(`${pathname}?${query}`, { page: target }),
    [pathname, query],
  );
  const itemProps = useCallback(
    (target: number) => ({ component: 'a', href: href(target) }),
    [href],
  );
  const controlProps = useCallback(
    (control: Control) => {
      const targets = {
        first: 1,
        previous: Math.max(1, page - 1),
        next: Math.min(total, page + 1),
        last: total,
      };
      return { component: 'a', href: href(targets[control]) };
    },
    [href, page, total],
  );

  return (
    <Pagination
      total={total}
      value={page}
      withEdges
      getItemProps={itemProps}
      getControlProps={controlProps}
    />
  );
}
