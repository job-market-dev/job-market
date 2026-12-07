import { Context, Effect, Layer } from 'effect';

import { Ashby } from './ashby/ashby.ts';
import type { Connector, ConnectorId } from './contract.ts';
import { Greenhouse } from './greenhouse/greenhouse.ts';
import { Linkedin } from './linkedin/linkedin.ts';
import { OpenTelegram } from './open-telegram/open-telegram.ts';

export class Connectors extends Context.Service<Connectors, Connector>()(
  '@job-market/connectors/Connectors',
  {
    make: Effect.gen(function* () {
      const openTelegram = yield* OpenTelegram;
      const linkedin = yield* Linkedin;
      const greenhouse = yield* Greenhouse;
      const ashby = yield* Ashby;

      const connectorOf = (id: ConnectorId): Connector => {
        switch (id) {
          case 'open-telegram':
            return openTelegram;
          case 'linkedin':
            return linkedin;
          case 'greenhouse':
            return greenhouse;
          case 'ashby':
            return ashby;
        }
      };

      return {
        drain: (source, options) =>
          connectorOf(source.connector).drain(source, options),
        mine: (publication) =>
          connectorOf(publication.connector).mine(publication),
      };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide([
      OpenTelegram.layer,
      Linkedin.layer,
      Greenhouse.layer,
      Ashby.layer,
    ]),
  );
}
