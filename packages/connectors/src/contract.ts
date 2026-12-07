import type { ClassificationError } from '@job-market/classifier';
import type {
  Connector as ConnectorId,
  LinkStatus,
} from '@job-market/db/values';
import type { ExtractedRole, ExtractionError } from '@job-market/extractor';
import type { PublicationForModel } from '@job-market/publication-text';
import type { EffectDrizzleQueryError } from 'drizzle-orm/effect-core';
import type { Effect } from 'effect';
import type { SqlError } from 'effect/sql/SqlError';

export type { ConnectorId };

export const DEPTH_DAYS = 7;

export type ParsedAuthor = {
  readonly externalId: string;
  readonly name: string;
  readonly url: string;
  readonly headline: string | null;
};

export type ParsedPublication = {
  readonly externalId: string;
  readonly url: string;
  readonly content: string;
  readonly publishedAt: Date | null;
  readonly author: ParsedAuthor | null;
  readonly payload?: Readonly<Record<string, unknown>>;
};

export type PublicationLink = {
  readonly url: string;
  readonly targetUrl: string | null;
  readonly status: LinkStatus;
  readonly reader: string | null;
  readonly error: string | null;
};

export type LinkedContent = {
  readonly content: string;
  readonly links: readonly PublicationLink[];
};

export type PublicationToStore = ParsedPublication & {
  readonly linked?: LinkedContent;
};

export type SourceRead<Cursor = unknown> = {
  readonly publications: readonly PublicationToStore[];
  readonly cursor: Cursor | null;
  readonly more?: boolean;
  readonly error?: Error;
};

export type DrainSource = {
  readonly id: string;
  readonly key: string;
  readonly config: unknown;
  readonly cursor: unknown;
};

export type DrainOptions = {
  readonly deadline: number;
};

type DrainWritten = {
  readonly inserted: number;
  readonly pendingIds: readonly string[];
  readonly cursor: unknown;
};

export type DrainResult =
  | (DrainWritten & { readonly status: 'done' | 'more' })
  | (DrainWritten & { readonly status: 'failed'; readonly error: Error });

export type ProcessOutcome =
  | { readonly kind: 'vacancy'; readonly roles: readonly ExtractedRole[] }
  | { readonly kind: 'not_vacancy'; readonly reason: 'empty' }
  | {
      readonly kind: 'not_vacancy';
      readonly reason: 'trash';
      readonly note: string;
    };

export type MinePublication = PublicationForModel & {
  readonly id: string;
};

export type MinedStatus = 'vacancy' | 'not_vacancy' | 'duplicate';

export type MineResult = {
  readonly status: MinedStatus;
  readonly vacancies: number;
};

export type DrainError = EffectDrizzleQueryError | SqlError;

export type MineError =
  | ClassificationError
  | ExtractionError
  | EffectDrizzleQueryError
  | SqlError;

export type Connector = {
  readonly id: ConnectorId;
  readonly drain: (
    source: DrainSource,
    options: DrainOptions,
  ) => Effect.Effect<DrainResult, DrainError>;
  readonly mine: (
    publication: MinePublication,
  ) => Effect.Effect<MineResult, MineError>;
};
