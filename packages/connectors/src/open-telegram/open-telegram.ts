import { Classifier } from '@job-market/classifier';
import { Extractor } from '@job-market/extractor';
import { Context, Effect, Layer, Option, Result, Schema } from 'effect';

import type {
  Connector,
  DrainOptions,
  DrainSource,
  MinePublication,
} from '../contract.ts';
import {
  drainResult,
  invalidConfig,
  noConfigSchema,
  readFailed,
  STRICT,
} from '../drain-steps.ts';
import { LinkReader } from '../link-reading.ts';
import { MineOutcomeStore, rolesOutcome } from '../mine-outcome-store.ts';
import { PublicationStore } from '../publication-store.ts';
import { makeChannelReader, telegramCursorSchema } from './read-channel.ts';
import { TelegramPages } from './telegram-pages.ts';

export class OpenTelegram extends Context.Service<OpenTelegram, Connector>()(
  '@job-market/connectors/OpenTelegram',
  {
    make: Effect.gen(function* () {
      const readChannel = yield* makeChannelReader;
      const links = yield* LinkReader;
      const store = yield* PublicationStore;
      const classifier = yield* Classifier;
      const extractor = yield* Extractor;
      const outcomes = yield* MineOutcomeStore;
      return {
        drain: Effect.fn('OpenTelegram.drain')(function* (
          source: DrainSource,
          { deadline }: DrainOptions,
        ) {
          const config = Schema.decodeUnknownResult(
            noConfigSchema,
            STRICT,
          )(source.config);
          if (Result.isFailure(config))
            return invalidConfig(source, config.failure);
          const cursor = Schema.decodeUnknownOption(
            telegramCursorSchema,
            STRICT,
          )(source.cursor);
          const read = yield* Effect.result(
            readChannel(source.key, Option.getOrNull(cursor), deadline),
          );
          if (Result.isFailure(read)) return readFailed(source, read.failure);
          const withLinks = yield* links.readLinks(read.success, deadline);
          const pendingIds = yield* store.save({
            connector: 'open-telegram',
            sourceId: source.id,
            cursor: withLinks.cursor,
            publications: withLinks.publications,
          });
          return drainResult(withLinks, pendingIds);
        }),
        mine: Effect.fn('OpenTelegram.mine')(function* (
          publication: MinePublication,
        ) {
          const verdict = yield* classifier.classify(publication);
          if (verdict.kind === 'not_vacancy')
            return yield* outcomes.save(publication.id, verdict);
          return yield* outcomes.save(
            publication.id,
            rolesOutcome(yield* extractor.extract(publication)),
          );
        }),
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([
      TelegramPages.layer,
      LinkReader.layer,
      PublicationStore.layer,
      Classifier.layer,
      Extractor.layer,
      MineOutcomeStore.layer,
    ]),
  );
}
