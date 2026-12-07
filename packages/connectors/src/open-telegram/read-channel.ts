import { Clock, Effect, Result, Schema } from 'effect';

import type { ParsedPublication, SourceRead } from '../contract.ts';
import type { DecodedSource } from '../decode-source.ts';
import type { TelegramMessage } from './parse-page.ts';
import { TelegramPages } from './telegram-pages.ts';

const CHANNEL_NAME = /^\w+$/u;

const telegramConfigSchema = Schema.Struct({
  channel: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(CHANNEL_NAME)),
  ),
});

const messageIdSchema = Schema.Int.check(Schema.isGreaterThan(0));

const telegramCursorSchema = Schema.Union([
  Schema.Struct({ cursorId: messageIdSchema }),
  Schema.Struct({
    cursorId: Schema.optionalKey(messageIdSchema),
    passTopId: messageIdSchema,
    resumeBeforeId: messageIdSchema,
  }),
]);

export type TelegramConfig = typeof telegramConfigSchema.Type;

export type TelegramCursor = {
  readonly cursorId?: number;
  readonly passTopId?: number;
  readonly resumeBeforeId?: number;
};

export const telegramSchemas = {
  config: telegramConfigSchema,
  cursor: telegramCursorSchema,
};

type TelegramSource = DecodedSource<TelegramConfig, TelegramCursor>;

type Pass = {
  readonly cursorId: number | null;
  readonly passTopId: number | null;
};

type PagePlan = {
  readonly messages: readonly TelegramMessage[];
  readonly nextBefore: number | null;
  readonly passTopId: number | null;
};

function planPage(
  messages: readonly TelegramMessage[],
  pass: Pass,
  cutoff: number,
): PagePlan {
  const { cursorId } = pass;
  const oldest = messages[0];
  const passTopId = pass.passTopId ?? messages.at(-1)?.id ?? null;
  const taken = messages.filter(
    (message) =>
      (cursorId === null || message.id > cursorId) &&
      message.postedAt.getTime() >= cutoff,
  );
  const reachedEnd =
    oldest === undefined ||
    (cursorId !== null && oldest.id <= cursorId) ||
    oldest.postedAt.getTime() < cutoff ||
    oldest.id <= 1;
  return {
    messages: taken,
    passTopId,
    nextBefore: reachedEnd ? null : oldest.id,
  };
}

function cursorOf(
  cursorId: number | null,
  passTopId: number | null,
  resumeBeforeId: number | null,
): TelegramCursor | null {
  const cursor = {
    ...(cursorId === null ? {} : { cursorId }),
    ...(passTopId === null ? {} : { passTopId }),
    ...(resumeBeforeId === null ? {} : { resumeBeforeId }),
  };
  return Object.keys(cursor).length === 0 ? null : cursor;
}

function toPublication(message: TelegramMessage): ParsedPublication {
  return {
    externalId: `${message.channel}/${String(message.id)}`,
    url: message.url,
    content: message.content,
    publishedAt: message.postedAt,
    author: {
      externalId: message.channel,
      name: message.authorName,
      url: `https://t.me/${message.channel}`,
      headline: null,
    },
  };
}

export const readChannel = Effect.fn('OpenTelegram.readChannel')(function* (
  source: TelegramSource,
  deadline: number,
) {
  const pages = yield* TelegramPages;
  const name = source.config.channel ?? source.key;
  const cutoff = source.since.getTime();
  const cursorId = source.cursor?.cursorId ?? null;
  let passTopId = source.cursor?.passTopId ?? null;
  let before = source.cursor?.resumeBeforeId ?? null;
  const publications: ParsedPublication[] = [];

  for (let fetched = 0; ; fetched += 1) {
    const cursor = cursorOf(cursorId, passTopId, before);
    if ((yield* Clock.currentTimeMillis) >= deadline) {
      return {
        publications,
        cursor,
        more: true,
      } satisfies SourceRead<TelegramCursor>;
    }

    const page = yield* Effect.result(
      pages.fetchPage(name, before ?? undefined),
    );
    if (Result.isFailure(page)) {
      if (fetched === 0) return yield* Effect.fail(page.failure);
      return {
        publications,
        cursor,
        more: false,
        error: page.failure,
      } satisfies SourceRead<TelegramCursor>;
    }

    const plan = planPage(
      page.success.messages,
      { cursorId, passTopId },
      cutoff,
    );
    publications.push(
      ...plan.messages.map((message) => toPublication(message)),
    );
    if (plan.nextBefore === null) {
      const top = Math.max(cursorId ?? 0, plan.passTopId ?? 0);
      return {
        publications,
        cursor: cursorOf(top === 0 ? null : top, null, null),
        more: false,
      } satisfies SourceRead<TelegramCursor>;
    }
    ({ passTopId } = plan);
    before = plan.nextBefore;
  }
});
