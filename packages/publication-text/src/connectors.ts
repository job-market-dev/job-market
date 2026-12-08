import type { Connector } from '@job-market/db/values';

const BOARD_NOTE =
  'вакансию опубликовал сам работодатель на своей доске вакансий. Компания — автор публикации';

export const CONNECTOR_LABELS: Readonly<
  Record<Connector, { readonly label: string; readonly note: string }>
> = {
  linkedin: {
    label: 'LinkedIn',
    note: 'пишет сам нанимающий: рекрутёр, менеджер или компания',
  },
  'open-telegram': {
    label: 'Telegram-канал',
    note: 'каналы-агрегаторы вакансий. Автор поста — канал, а не работодатель: компанию, условия и способ отклика бери из текста поста',
  },
  greenhouse: {
    label: 'Доска вакансий компании',
    note: BOARD_NOTE,
  },
  ashby: {
    label: 'Доска вакансий компании',
    note: BOARD_NOTE,
  },
};

export const CONNECTORS_NOTE = `Посты приходят из таких источников:
${[...new Set(Object.values(CONNECTOR_LABELS).map(({ label, note }) => `- ${label} — ${note}.`))].join('\n')}`;
