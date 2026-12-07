import { Classifier } from '@job-market/classifier';
import { Extractor } from '@job-market/extractor';
import type { ExtractedRole } from '@job-market/extractor';
import type { PublicationForModel } from '@job-market/publication-text';
import { Effect } from 'effect';

import type { ProcessOutcome } from './contract.ts';

export const NO_ROLES_NOTE = 'экстрактор не нашёл ролей';

const EMPTY_OUTCOME = { kind: 'not_vacancy', reason: 'empty' } as const;

function hasNoLetters(content: string): boolean {
  return !/\p{L}/u.test(content);
}

function rolesOutcome(roles: readonly ExtractedRole[]): ProcessOutcome {
  return roles.length === 0
    ? { kind: 'not_vacancy', reason: 'trash', note: NO_ROLES_NOTE }
    : { kind: 'vacancy', roles };
}

export const classifyAndExtract = Effect.fn('classifyAndExtract')(function* (
  publication: PublicationForModel,
) {
  if (hasNoLetters(publication.content)) return EMPTY_OUTCOME;
  const classifier = yield* Classifier;
  const classification = yield* classifier.classify(publication);
  if (classification.kind === 'not_vacancy') return classification;
  const extractor = yield* Extractor;
  return rolesOutcome(yield* extractor.extract(publication));
});

export const extractOnly = Effect.fn('extractOnly')(function* (
  publication: PublicationForModel,
) {
  if (hasNoLetters(publication.content)) return EMPTY_OUTCOME;
  const extractor = yield* Extractor;
  return rolesOutcome(yield* extractor.extract(publication));
});
