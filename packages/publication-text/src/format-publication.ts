import type { Connector } from '@job-market/db/values';

import { CONNECTOR_LABELS } from './connectors.ts';

export type PublicationForModel = {
  readonly connector: Connector;
  readonly content: string;
  readonly postedAt: Date;
  readonly author: {
    readonly name: string;
    readonly url: string;
    readonly headline: string | null;
  } | null;
};

export function formatPublication(publication: PublicationForModel): string {
  const { author } = publication;
  const lines = [`Источник: ${CONNECTOR_LABELS[publication.connector].label}`];
  if (author !== null) {
    lines.push(`Автор: ${author.name}`);
    if (author.headline !== null)
      lines.push(`Подпись автора: ${author.headline}`);
    lines.push(`Ссылка на автора: ${author.url}`);
  }
  lines.push(`Опубликован: ${publication.postedAt.toISOString()}`);
  return `<post>
${lines.join('\n')}

${publication.content}
</post>`;
}
