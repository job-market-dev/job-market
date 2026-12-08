import { Db } from '@job-market/db';
import { Context, Effect, Layer } from 'effect';

import { ExtractionError } from './extraction-error.ts';
import type { OccupationNode } from './occupations.ts';

export class OccupationTree extends Context.Service<
  OccupationTree,
  {
    readonly load: Effect.Effect<readonly OccupationNode[], ExtractionError>;
  }
>()('@job-market/extractor/OccupationTree') {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const db = yield* Db;
      return {
        load: db.query.occupations.findMany().pipe(
          Effect.map((rows) =>
            rows.map((row): OccupationNode => ({
              id: row.id,
              parentId: row.parentId,
              name: row.name,
              description: row.description,
              archived: row.archivedAt !== null,
            })),
          ),
          Effect.mapError((cause) => new ExtractionError({ cause })),
        ),
      };
    }),
  );
}
