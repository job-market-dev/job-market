import { Extractor } from '@job-market/extractor';
import { Context, Effect, Layer, Option, Result, Schema } from 'effect';

import type { Connector, DrainSource, MinePublication } from '../contract.ts';
import {
  drainResult,
  invalidConfig,
  readFailed,
  STRICT,
} from '../drain-steps.ts';
import { boardCursorSchema } from '../job-board/poll.ts';
import { MineOutcomeStore, rolesOutcome } from '../mine-outcome-store.ts';
import { PublicationStore } from '../publication-store.ts';
import { AshbyBoards } from './ashby-boards.ts';
import { ashbyConfigSchema, makeBoardReader } from './read-board.ts';

export class Ashby extends Context.Service<Ashby, Connector>()(
  '@job-market/connectors/Ashby',
  {
    make: Effect.gen(function* () {
      const readBoard = yield* makeBoardReader;
      const store = yield* PublicationStore;
      const extractor = yield* Extractor;
      const outcomes = yield* MineOutcomeStore;
      return {
        drain: Effect.fn('Ashby.drain')(function* (source: DrainSource) {
          const config = Schema.decodeUnknownResult(
            ashbyConfigSchema,
            STRICT,
          )(source.config);
          if (Result.isFailure(config))
            return invalidConfig(source, config.failure);
          const cursor = Schema.decodeUnknownOption(
            boardCursorSchema,
            STRICT,
          )(source.cursor);
          const read = yield* Effect.result(
            readBoard(source.key, config.success, Option.getOrNull(cursor)),
          );
          if (Result.isFailure(read)) return readFailed(source, read.failure);
          const pendingIds = yield* store.save({
            connector: 'ashby',
            sourceId: source.id,
            cursor: read.success.cursor,
            publications: read.success.publications,
          });
          return drainResult(read.success, pendingIds);
        }),
        mine: Effect.fn('Ashby.mine')(function* (publication: MinePublication) {
          const roles = yield* extractor.extract(publication);
          return yield* outcomes.save(publication.id, rolesOutcome(roles));
        }),
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([
      AshbyBoards.layer,
      PublicationStore.layer,
      Extractor.layer,
      MineOutcomeStore.layer,
    ]),
  );
}
