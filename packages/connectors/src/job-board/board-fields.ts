import { Schema } from 'effect';

const OFFSET_MOMENT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/u;

export const offsetMomentSchema = Schema.String.check(
  Schema.isPattern(OFFSET_MOMENT),
);

export const nullishString = Schema.optional(Schema.NullOr(Schema.String));

export function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}
