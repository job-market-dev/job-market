/* oxlint-disable import/max-dependencies -- реестр собирает все четыре коннектора вместе с живыми слоями их зависимостей */
import { Classifier } from '@job-market/classifier';
import { Enricher } from '@job-market/enricher';
import { Extractor } from '@job-market/extractor';
import { Context, Effect, Layer, Option } from 'effect';

import { AshbyBoards } from './ashby/ashby-boards.ts';
import { makeAshby } from './ashby/ashby.ts';
import type { Connector, ConnectorId } from './contract.ts';
import { GreenhouseBoards } from './greenhouse/greenhouse-boards.ts';
import { makeGreenhouse } from './greenhouse/greenhouse.ts';
import { LinkedinSearch } from './linkedin/linkedin-search.ts';
import { makeLinkedin } from './linkedin/linkedin.ts';
import { makeOpenTelegram } from './open-telegram/open-telegram.ts';
import { TelegramPages } from './open-telegram/telegram-pages.ts';

type ConnectorRegistry = {
  readonly get: (id: string) => Option.Option<Connector>;
  readonly ids: readonly ConnectorId[];
};

export class Connectors extends Context.Service<
  Connectors,
  ConnectorRegistry
>()('@job-market/connectors/Connectors') {
  static readonly layer = Layer.effect(
    this,
    Effect.all([
      makeOpenTelegram,
      makeLinkedin,
      makeGreenhouse,
      makeAshby,
    ]).pipe(
      Effect.map((connectors): ConnectorRegistry => ({
        get: (id) =>
          Option.fromNullishOr(
            connectors.find((connector) => connector.id === id),
          ),
        ids: connectors.map((connector) => connector.id),
      })),
    ),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        TelegramPages.layer,
        LinkedinSearch.layer,
        GreenhouseBoards.layer,
        AshbyBoards.layer,
        Classifier.layer,
        Extractor.layer,
        Enricher.layer,
      ),
    ),
  );
}
