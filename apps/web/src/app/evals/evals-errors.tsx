import { Alert } from '@mantine/core';
import type { ReactNode } from 'react';

export function LoadError({ what }: Readonly<{ what: string }>): ReactNode {
  return (
    <Alert color="red" title="Ошибка" role="alert">
      Не удалось загрузить {what}. Подробности — в логах Vercel.
    </Alert>
  );
}
