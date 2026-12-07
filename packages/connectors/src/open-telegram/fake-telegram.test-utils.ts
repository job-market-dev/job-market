import type { Classifier } from '@job-market/classifier';
import type { Db } from '@job-market/db';
import type { Extractor } from '@job-market/extractor';
import { Effect, Layer } from 'effect';

import {
  linkReaderWith,
  linksAsRead,
  noMining,
  storesOnTestDb,
} from '../connector.test-utils.ts';
import type { PublicationStore } from '../publication-store.ts';
import { OpenTelegram } from './open-telegram.ts';
import type { TelegramMessage } from './parse-page.ts';
import { TelegramPages } from './telegram-pages.ts';
import type { TelegramPagesShape } from './telegram-pages.ts';
import { TelegramRequestError } from './telegram-request-error.ts';

export type FakeTelegramOptions = {
  readonly pageSize?: number;
  readonly failOnCall?: number;
  readonly onEachPage?: Effect.Effect<void>;
};

export type FakeTelegramPages = TelegramPagesShape & {
  readonly calls: readonly (number | undefined)[];
};

export function fakeTelegramPages(
  messages: ReadonlyMap<string, readonly TelegramMessage[]>,
  options: FakeTelegramOptions = {},
): FakeTelegramPages {
  const pageSize = options.pageSize ?? 3;
  const calls: (number | undefined)[] = [];
  return {
    calls,
    fetchPage: (channel, before) =>
      Effect.suspend(() => {
        calls.push(before);
        if (calls.length === options.failOnCall) {
          return Effect.fail(
            new TelegramRequestError({ channel, cause: new Error('HTTP 429') }),
          );
        }
        const older = (messages.get(channel) ?? [])
          .filter((item) => before === undefined || item.id < before)
          .toSorted((left, right) => left.id - right.id);
        return Effect.succeed({ messages: older.slice(-pageSize) });
      }).pipe(Effect.tap(() => options.onEachPage ?? Effect.void)),
  };
}

export function telegramMessage(
  channel: string,
  id: number,
  options: {
    readonly now: Date;
    readonly daysAgo: number;
    readonly content?: string;
  },
): TelegramMessage {
  return {
    channel,
    id,
    url: `https://t.me/${channel}/${String(id)}`,
    content: options.content ?? `Вакансия ${String(id)}`,
    postedAt: new Date(
      options.now.getTime() - options.daysAgo * 24 * 60 * 60 * 1000,
    ),
    authorName: `Канал ${channel}`,
  };
}

export function openTelegramReading(
  pages: TelegramPagesShape,
): Layer.Layer<OpenTelegram, never, PublicationStore> {
  return OpenTelegram.layerWithoutDependencies.pipe(
    Layer.provide([Layer.succeed(TelegramPages, pages), linksAsRead, noMining]),
  );
}

export function openTelegramOnTestDb(
  pages: TelegramPagesShape,
  models: {
    readonly classifier: Layer.Layer<Classifier>;
    readonly extractor: Layer.Layer<Extractor>;
    readonly enrich?: Parameters<typeof linkReaderWith>[0];
  },
): Layer.Layer<OpenTelegram | Db> {
  return OpenTelegram.layerWithoutDependencies.pipe(
    Layer.provide([
      Layer.succeed(TelegramPages, pages),
      models.classifier,
      models.extractor,
      linkReaderWith(models.enrich),
    ]),
    Layer.provideMerge(storesOnTestDb),
  );
}
