import { Db, publications } from '@job-market/db';
import type { ExtractedRole } from '@job-market/extractor';
import { eq, sql } from 'drizzle-orm';
import { Context, Effect, Layer } from 'effect';

import type { MineResult, ProcessOutcome } from './contract.ts';
import { makeVacancyWriter } from './save-vacancies.ts';
import type { VacancyToSave } from './save-vacancies.ts';
import { makePlaceLocator } from './vacancy-places.ts';
import type { LocatedPlaces } from './vacancy-places.ts';

export const NO_ROLES_NOTE = 'экстрактор не нашёл ролей';

type PublicationOutcome =
  | { readonly status: 'vacancy' }
  | { readonly status: 'duplicate'; readonly originalId: string }
  | {
      readonly status: 'not_vacancy';
      readonly reason: 'trash';
      readonly note: string;
    };

export function rolesOutcome(roles: readonly ExtractedRole[]): ProcessOutcome {
  return roles.length === 0
    ? { kind: 'not_vacancy', reason: 'trash', note: NO_ROLES_NOTE }
    : { kind: 'vacancy', roles };
}

function vacanciesToSave(
  roles: readonly ExtractedRole[],
  located: readonly LocatedPlaces[],
): VacancyToSave[] {
  return roles.flatMap((role, index): VacancyToSave[] => {
    const places = located[index];
    if (places === undefined) return [];
    const { places: _words, ...fields } = role;
    return [{ ...fields, ...places }];
  });
}

export class MineOutcomeStore extends Context.Service<MineOutcomeStore>()(
  '@job-market/connectors/MineOutcomeStore',
  {
    make: Effect.gen(function* () {
      const db = yield* Db;
      const locateVacancyPlaces = yield* makePlaceLocator;
      const saveVacancies = yield* makeVacancyWriter;

      const setOutcome = Effect.fn('setOutcome')(function* (
        publicationId: string,
        outcome: PublicationOutcome,
      ) {
        yield* db
          .update(publications)
          .set({
            status: outcome.status,
            notVacancyReason:
              outcome.status === 'not_vacancy' ? outcome.reason : null,
            note: outcome.status === 'not_vacancy' ? outcome.note : null,
            duplicateOfId:
              outcome.status === 'duplicate' ? outcome.originalId : null,
            processedAt: sql`now()`,
          })
          .where(eq(publications.id, publicationId));
      });

      const writeOutcome = Effect.fn('writeOutcome')(function* (
        publicationId: string,
        outcome: ProcessOutcome,
        roles: readonly VacancyToSave[],
      ) {
        if (outcome.kind !== 'vacancy') {
          yield* setOutcome(publicationId, {
            status: 'not_vacancy',
            reason: outcome.reason,
            note: outcome.note,
          });
          return { status: 'not_vacancy', vacancies: 0 } satisfies MineResult;
        }
        const { saved, duplicateOf } = yield* saveVacancies(
          publicationId,
          roles,
        );
        const [originalId] = duplicateOf;
        if (saved === 0 && originalId !== undefined) {
          yield* setOutcome(publicationId, { status: 'duplicate', originalId });
          return { status: 'duplicate', vacancies: 0 } satisfies MineResult;
        }
        yield* setOutcome(publicationId, { status: 'vacancy' });
        return { status: 'vacancy', vacancies: saved } satisfies MineResult;
      });

      return {
        save: Effect.fn('MineOutcomeStore.save')(function* (
          publicationId: string,
          outcome: ProcessOutcome,
        ) {
          const roles =
            outcome.kind === 'vacancy'
              ? vacanciesToSave(
                  outcome.roles,
                  yield* locateVacancyPlaces(outcome.roles),
                )
              : [];
          const saved: MineResult = yield* db.transaction(() =>
            writeOutcome(publicationId, outcome, roles),
          );
          return saved;
        }),
      };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
