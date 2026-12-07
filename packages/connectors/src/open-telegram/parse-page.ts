import { Result } from 'effect';

import {
  decodeEntities,
  htmlToMarkdown,
  stripTags,
} from '../markdown/html-to-markdown.ts';
import { TelegramPageError } from './telegram-page-error.ts';

export type TelegramMessage = {
  readonly channel: string;
  readonly id: number;
  readonly url: string;
  readonly content: string;
  readonly postedAt: Date;
  readonly authorName: string;
};

export type ChannelPage = {
  readonly messages: readonly TelegramMessage[];
};

const MESSAGE_SEPARATOR = '<div class="tgme_widget_message_wrap';

function parseMessage(
  block: string,
  channel: string,
): Result.Result<TelegramMessage, TelegramPageError> {
  const post = /data-post="([^"/]+)\/(\d+)"/u.exec(block);
  if (post === null) {
    return Result.fail(
      new TelegramPageError({ channel, reason: 'Message has no data-post' }),
    );
  }
  const [, postChannel = '', rawId = ''] = post;
  if (postChannel.toLowerCase() !== channel) {
    return Result.fail(
      new TelegramPageError({
        channel,
        reason: `Message belongs to ${postChannel}, expected ${channel}`,
      }),
    );
  }

  const time =
    /class="tgme_widget_message_date"[^>]*>\s*<time datetime="([^"]+)"/u.exec(
      block,
    );
  const postedAt = new Date(time?.[1] ?? '');
  if (Number.isNaN(postedAt.getTime())) {
    return Result.fail(
      new TelegramPageError({
        channel,
        reason: `Message ${rawId} has no valid date`,
      }),
    );
  }

  const owner = /class="tgme_widget_message_owner_name"[^>]*>(.*?)<\/a>/su.exec(
    block,
  );
  const authorName = decodeEntities(stripTags(owner?.[1] ?? '')).trim();

  const text =
    /class="tgme_widget_message_text js-message_text"[^>]*>(.*?)<\/div>/su.exec(
      block,
    );

  const id = Number(rawId);
  return Result.succeed({
    channel,
    id,
    url: `https://t.me/${channel}/${rawId}`,
    content: htmlToMarkdown(text?.[1] ?? ''),
    postedAt,
    authorName: authorName === '' ? channel : authorName,
  });
}

export function parseChannelPage(
  html: string,
  channel: string,
): Result.Result<ChannelPage, TelegramPageError> {
  if (!html.includes('tgme_channel_history')) {
    return Result.fail(
      new TelegramPageError({
        channel,
        reason:
          'Page has no message history: preview is off or channel does not exist',
      }),
    );
  }
  const blocks = html.split(MESSAGE_SEPARATOR).slice(1);
  return Result.all(blocks.map((block) => parseMessage(block, channel))).pipe(
    Result.map((messages) => ({
      messages: messages.toSorted((left, right) => left.id - right.id),
    })),
  );
}
