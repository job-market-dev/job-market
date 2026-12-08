import { Effect, Schema } from 'effect';

export type LinkedinPost = {
  readonly id: string;
  readonly url: string;
  readonly content: string;
  readonly postedAt: Date;
  readonly author: LinkedinPostAuthor;
};

export type LinkedinPostAuthor = {
  readonly name: string;
  readonly url: string;
  readonly headline: string | null;
  readonly publicIdentifier: string | null;
};

const itemTypeSchema = Schema.Struct({ type: Schema.optional(Schema.Unknown) });

const postSchema = Schema.Struct({
  id: Schema.String,
  linkedinUrl: Schema.String,
  content: Schema.optional(Schema.Unknown),
  author: Schema.Struct({
    name: Schema.String,
    linkedinUrl: Schema.String,
    info: Schema.optional(Schema.Unknown),
    publicIdentifier: Schema.optional(Schema.Unknown),
  }),
  postedAt: Schema.Union([
    Schema.Struct({ timestamp: Schema.Number }),
    Schema.Struct({ date: Schema.DateFromString }),
  ]),
});

type PostItem = typeof postSchema.Type;

const nonEmptyString = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

function toPost(item: PostItem): LinkedinPost {
  const { author, postedAt } = item;
  return {
    id: item.id,
    url: item.linkedinUrl,
    content: typeof item.content === 'string' ? item.content : '',
    postedAt:
      'timestamp' in postedAt ? new Date(postedAt.timestamp) : postedAt.date,
    author: {
      name: author.name,
      url: author.linkedinUrl,
      headline: nonEmptyString(author.info),
      publicIdentifier: nonEmptyString(author.publicIdentifier),
    },
  };
}

export const parsePost = Effect.fnUntraced(function* (item: unknown) {
  const { type } = yield* Schema.decodeUnknownEffect(itemTypeSchema)(item);
  if (type !== undefined && type !== 'post') return null;
  return toPost(yield* Schema.decodeUnknownEffect(postSchema)(item));
});
