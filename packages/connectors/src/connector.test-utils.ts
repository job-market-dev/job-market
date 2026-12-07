import { Classifier } from '@job-market/classifier';
import { Enricher } from '@job-market/enricher';
import type { Enrichment } from '@job-market/enricher';
import { Extractor } from '@job-market/extractor';
import { Effect, Layer } from 'effect';
import type { Context } from 'effect';
import { TestClock } from 'effect/testing';

import type { Connector, DrainResult, DrainSource } from './contract.ts';
import { succeeded, testDbLayer } from './fixtures.test-utils.ts';
import { LinkReader } from './link-reading.ts';
import { MineOutcomeStore } from './mine-outcome-store.ts';
import { PublicationStore } from './publication-store.ts';
import type { PublicationsToStore } from './publication-store.ts';

export function fakeEnricher(
  enrich: (text: string) => Enrichment = (text) => ({ text, links: [] }),
): Layer.Layer<Enricher> {
  return Layer.succeed(Enricher, {
    enrich: (texts: readonly string[]) =>
      Effect.succeed(texts.map((text) => enrich(text))),
  });
}

export const storesOnTestDb = Layer.mergeAll(
  PublicationStore.layer,
  MineOutcomeStore.layer,
).pipe(Layer.provideMerge(testDbLayer));

export function linkReaderWith(
  enrich?: (text: string) => Enrichment,
): Layer.Layer<LinkReader> {
  return LinkReader.layerWithoutDependencies.pipe(
    Layer.provide(fakeEnricher(enrich)),
  );
}

export const linksAsRead = Layer.succeed(
  LinkReader,
  LinkReader.of({ readLinks: (read) => Effect.succeed(read) }),
);

const notExpected = (what: string) =>
  Effect.die(new Error(`${what} is not expected`));

export const noMining = Layer.mergeAll(
  Layer.succeed(
    Classifier,
    Classifier.of({ classify: () => notExpected('classify') }),
  ),
  Layer.succeed(
    Extractor,
    Extractor.of({ extract: () => notExpected('extract') }),
  ),
  Layer.succeed(
    MineOutcomeStore,
    MineOutcomeStore.of({ save: () => notExpected('save of an outcome') }),
  ),
);

export type FakePublicationStore = {
  readonly layer: Layer.Layer<PublicationStore>;
  readonly batches: readonly PublicationsToStore[];
};

export function fakePublicationStore(): FakePublicationStore {
  const batches: PublicationsToStore[] = [];
  const layer = Layer.succeed(
    PublicationStore,
    PublicationStore.of({
      save: (batch) =>
        Effect.sync(() => {
          batches.push(batch);
          return batch.publications.map(
            (publication) => publication.externalId,
          );
        }),
    }),
  );
  return { layer, batches };
}

export type Drained = {
  readonly result: DrainResult;
  readonly batch: PublicationsToStore | undefined;
};

export async function drainedAt<Self>(
  service: Context.Key<Self, Connector>,
  layer: Layer.Layer<Self, never, PublicationStore>,
  source: Omit<DrainSource, 'id'>,
  options: { readonly now: Date; readonly deadline?: number },
): Promise<Drained> {
  const store = fakePublicationStore();
  const result = await succeeded(
    Effect.gen(function* () {
      yield* TestClock.setTime(options.now.getTime());
      const connector = yield* service;
      return yield* connector.drain(
        { id: 'source', ...source },
        { deadline: options.deadline ?? Number.MAX_SAFE_INTEGER },
      );
    }).pipe(
      Effect.provide(layer),
      Effect.provide(store.layer),
      Effect.provide(TestClock.layer()),
    ),
  );
  return { result, batch: store.batches[0] };
}
