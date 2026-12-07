import { Db, publications } from '@job-market/db';
import type { ExtractedRole } from '@job-market/extractor';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import type { MineResult, ProcessOutcome } from './contract.ts';
import { saveVacancies } from './save-vacancies.ts';
import type { VacancyToSave } from './save-vacancies.ts';
import { locateVacancyPlaces } from './vacancy-places.ts';

type PublicationOutcome =
  | { readonly status: 'vacancy' }
  | { readonly status: 'duplicate'; readonly originalId: string }
  | { readonly status: 'not_vacancy'; readonly reason: 'empty' }
  | {
      readonly status: 'not_vacancy';
      readonly reason: 'trash';
      readonly note: string;
    };

const setOutcome = Effect.fn('setOutcome')(function* (
  publicationId: string,
  outcome: PublicationOutcome,
) {
  const db = yield* Db;
  yield* db
    .update(publications)
    .set({
      status: outcome.status,
      notVacancyReason:
        outcome.status === 'not_vacancy' ? outcome.reason : null,
      note:
        outcome.status === 'not_vacancy' && outcome.reason === 'trash'
          ? outcome.note
          : null,
      duplicateOfId: outcome.status === 'duplicate' ? outcome.originalId : null,
      processedAt: sql`now()`,
    })
    .where(eq(publications.id, publicationId));
});

const vacanciesToSave = Effect.fn('vacanciesToSave')(function* (
  roles: readonly ExtractedRole[],
) {
  const located = yield* locateVacancyPlaces(roles);
  return roles.flatMap((role, index): VacancyToSave[] => {
    const places = located[index];
    if (places === undefined) return [];
    const { places: _words, ...fields } = role;
    return [{ ...fields, ...places }];
  });
});

function notVacancyOutcome(
  outcome: Exclude<ProcessOutcome, { readonly kind: 'vacancy' }>,
): PublicationOutcome {
  return outcome.reason === 'empty'
    ? { status: 'not_vacancy', reason: 'empty' }
    : { status: 'not_vacancy', reason: 'trash', note: outcome.note };
}

const writeOutcome = Effect.fn('writeOutcome')(function* (
  publicationId: string,
  outcome: ProcessOutcome,
  roles: readonly VacancyToSave[],
) {
  if (outcome.kind !== 'vacancy') {
    yield* setOutcome(publicationId, notVacancyOutcome(outcome));
    return { status: 'not_vacancy', vacancies: 0 } satisfies MineResult;
  }
  const { saved, duplicateOf } = yield* saveVacancies(publicationId, roles);
  const [originalId] = duplicateOf;
  if (saved === 0 && originalId !== undefined) {
    yield* setOutcome(publicationId, { status: 'duplicate', originalId });
    return { status: 'duplicate', vacancies: 0 } satisfies MineResult;
  }
  yield* setOutcome(publicationId, { status: 'vacancy' });
  return { status: 'vacancy', vacancies: saved } satisfies MineResult;
});

export const saveMineOutcome = Effect.fn('saveMineOutcome')(function* (
  publicationId: string,
  outcome: ProcessOutcome,
) {
  const roles =
    outcome.kind === 'vacancy' ? yield* vacanciesToSave(outcome.roles) : [];
  const db = yield* Db;
  const saved: MineResult = yield* db.transaction(() =>
    writeOutcome(publicationId, outcome, roles),
  );
  return saved;
});
