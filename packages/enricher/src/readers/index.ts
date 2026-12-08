import { Apify } from '@job-market/apify';
import { Context, Effect, Layer } from 'effect';

import type { Reader } from '../reader.ts';
import { linkedinJobReader } from './linkedin-job.ts';
import { linkedinPostReader } from './linkedin-post.ts';

export class Readers extends Context.Service<Readers, readonly Reader[]>()(
  '@job-market/enricher/Readers',
) {
  static readonly layer = Layer.effect(
    this,
    Effect.all([linkedinJobReader, linkedinPostReader]),
  ).pipe(Layer.provide(Apify.layer));
}
