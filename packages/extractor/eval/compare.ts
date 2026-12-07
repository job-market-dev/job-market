import { placeKey } from '@job-market/geo';
import type { ResolvedPlace } from '@job-market/geo/server';

import type { ExtractedRole } from '../src/normalize.ts';
import { ancestors, isLeaf } from '../src/occupations.ts';
import type { OccupationNode } from '../src/occupations.ts';

type PlaceLabel = { readonly role: string; readonly key: string };
type LanguageLabel = {
  readonly code: string;
  readonly level: string | null;
};

const EXACT_FIELDS = [
  'hiringParty',
  'seniority',
  'workplace',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'salaryPeriod',
  'salaryGross',
  'equity',
  'relocation',
  'visaSponsorship',
  'isRemoteFromAnywhere',
  'experienceYearsMin',
] as const;

const TEXT_FIELDS = ['title', 'company'] as const;

const SET_FIELDS = [
  'employmentTypes',
  'skills',
  'niceSkills',
  'languages',
  'places',
] as const;

const NON_EMPTY_FIELDS = [
  'suggestedOccupation',
  'responsibilities',
  'requirements',
  'benefits',
] as const;

type ExactField = (typeof EXACT_FIELDS)[number];
type TextField = (typeof TEXT_FIELDS)[number];
type SetField = (typeof SET_FIELDS)[number];
type NonEmptyField = (typeof NON_EMPTY_FIELDS)[number];
type Scalar = string | number | boolean | null;

const COMPARED_FIELDS = [
  ...TEXT_FIELDS,
  'occupationId',
  ...EXACT_FIELDS,
  ...SET_FIELDS,
  ...NON_EMPTY_FIELDS,
] as const;
type ComparedField = (typeof COMPARED_FIELDS)[number];

type SetValues = {
  readonly occupationId: string;
  readonly employmentTypes: readonly string[];
  readonly skills: readonly string[];
  readonly niceSkills: readonly string[];
  readonly languages: readonly LanguageLabel[];
  readonly places: readonly PlaceLabel[];
};

export type ActualRole = Partial<
  Readonly<Record<ExactField, Scalar>> &
    Readonly<Record<TextField, string | null>> &
    Readonly<Record<NonEmptyField, string | readonly string[] | null>> &
    SetValues
>;

export type ExpectedRole = Partial<
  Readonly<Record<ExactField, Scalar>> &
    Readonly<Record<TextField, string | null>> &
    Readonly<Record<NonEmptyField, boolean>> &
    SetValues
>;

type OccupationDrift = 'ancestor' | 'descendant' | 'other_branch';

type FieldResult =
  | {
      readonly kind: 'exact';
      readonly match: boolean;
      readonly expected: Scalar;
      readonly actual: Scalar;
    }
  | {
      readonly kind: 'set';
      readonly match: boolean;
      readonly truePositives: number;
      readonly expected: readonly string[];
      readonly actual: readonly string[];
    }
  | {
      readonly kind: 'occupation';
      readonly match: boolean;
      readonly drift: OccupationDrift | null;
      readonly expected: string;
      readonly actual: string;
    };

type RoleComparison = Partial<Readonly<Record<ComparedField, FieldResult>>>;

export type CaseComparison = {
  readonly roleCount: {
    readonly expected: number;
    readonly actual: number;
    readonly match: boolean;
  };
  readonly roles: readonly RoleComparison[];
};

function setItems(
  field: SetField,
  role: ActualRole | ExpectedRole,
): readonly string[] | undefined {
  if (field === 'languages') {
    return role.languages?.map((language) =>
      `${language.code}:${language.level ?? 'null'}`.toLowerCase(),
    );
  }
  if (field === 'places') {
    return role.places?.map((place) =>
      `${place.role} ${place.key}`.toLowerCase(),
    );
  }
  return role[field]?.map((item) => item.trim().toLowerCase());
}

function compareSets(
  expectedItems: readonly string[],
  actualItems: readonly string[],
): FieldResult {
  const expected = [...new Set(expectedItems)];
  const actual = [...new Set(actualItems)];
  const truePositives = actual.filter((item) => expected.includes(item)).length;
  return {
    kind: 'set',
    match: truePositives === expected.length && truePositives === actual.length,
    truePositives,
    expected,
    actual,
  };
}

function compareOccupation(
  tree: readonly OccupationNode[],
  expected: string,
  actual: string,
): FieldResult {
  if (expected === actual) {
    return { kind: 'occupation', match: true, drift: null, expected, actual };
  }
  const drift: OccupationDrift = ancestors(tree, expected).includes(actual)
    ? 'ancestor'
    : ancestors(tree, actual).includes(expected)
      ? 'descendant'
      : 'other_branch';
  return { kind: 'occupation', match: false, drift, expected, actual };
}

function isNonEmpty(value: string | readonly string[] | null): boolean {
  if (value === null) return false;
  return typeof value === 'string' ? value.trim() !== '' : value.length > 0;
}

function normalizeText(value: string | null): string | null {
  return value === null ? null : value.trim().toLowerCase();
}

function exact(
  expected: Scalar,
  actual: Scalar,
  match = expected === actual,
): FieldResult {
  return { kind: 'exact', match, expected, actual };
}

function compareRole(
  tree: readonly OccupationNode[],
  expected: ExpectedRole,
  actual: ActualRole,
): RoleComparison {
  const result: Partial<Record<ComparedField, FieldResult>> = {};
  for (const field of EXACT_FIELDS) {
    const [want, got] = [expected[field], actual[field]];
    if (want !== undefined && got !== undefined)
      result[field] = exact(want, got);
  }
  for (const field of TEXT_FIELDS) {
    const [want, got] = [expected[field], actual[field]];
    if (want !== undefined && got !== undefined) {
      result[field] = exact(
        want,
        got,
        normalizeText(want) === normalizeText(got),
      );
    }
  }
  for (const field of SET_FIELDS) {
    const [want, got] = [setItems(field, expected), setItems(field, actual)];
    if (want !== undefined && got !== undefined)
      result[field] = compareSets(want, got);
  }
  for (const field of NON_EMPTY_FIELDS) {
    const [want, got] = [expected[field], actual[field]];
    if (want !== undefined && got !== undefined)
      result[field] = exact(want, isNonEmpty(got));
  }
  if (
    expected.occupationId !== undefined &&
    actual.occupationId !== undefined
  ) {
    result.occupationId = compareOccupation(
      tree,
      expected.occupationId,
      actual.occupationId,
    );
  }
  return result;
}

export function compareCase(
  tree: readonly OccupationNode[],
  expected: readonly ExpectedRole[],
  actual: readonly ActualRole[],
): CaseComparison {
  return {
    roleCount: {
      expected: expected.length,
      actual: actual.length,
      match: expected.length === actual.length,
    },
    roles: expected.flatMap((want, index) => {
      const got = actual[index];
      return got === undefined ? [] : [compareRole(tree, want, got)];
    }),
  };
}

type FieldSummary = {
  readonly compared: number;
  readonly matched: number;
  readonly precision?: number;
  readonly recall?: number;
  readonly drift?: Readonly<Record<OccupationDrift, number>>;
};

export type Summary = {
  readonly cases: number;
  readonly errors: number;
  readonly roleCount: { readonly compared: number; readonly matched: number };
  readonly fields: Partial<Readonly<Record<ComparedField, FieldSummary>>>;
};

function summarizeField(results: readonly FieldResult[]): FieldSummary {
  const base = {
    compared: results.length,
    matched: results.filter((result) => result.match).length,
  };
  const sets = results.flatMap((result) =>
    result.kind === 'set' ? [result] : [],
  );
  if (sets.length > 0) {
    const sum = (count: (result: (typeof sets)[number]) => number): number =>
      sets.reduce((total, result) => total + count(result), 0);
    const truePositives = sum((result) => result.truePositives);
    const actual = sum((result) => result.actual.length);
    const expected = sum((result) => result.expected.length);
    return {
      ...base,
      precision: actual === 0 ? 1 : truePositives / actual,
      recall: expected === 0 ? 1 : truePositives / expected,
    };
  }
  const drifts = results.flatMap((result) =>
    result.kind === 'occupation' && result.drift !== null ? [result.drift] : [],
  );
  if (results.some((result) => result.kind === 'occupation')) {
    const count = (drift: OccupationDrift): number =>
      drifts.filter((item) => item === drift).length;
    return {
      ...base,
      drift: {
        ancestor: count('ancestor'),
        descendant: count('descendant'),
        other_branch: count('other_branch'),
      },
    };
  }
  return base;
}

export function summarize(
  comparisons: readonly (CaseComparison | null)[],
): Summary {
  const compared = comparisons.filter((comparison) => comparison !== null);
  const byField = new Map<ComparedField, FieldResult[]>();
  for (const role of compared.flatMap((comparison) => comparison.roles)) {
    for (const field of COMPARED_FIELDS) {
      const result = role[field];
      if (result !== undefined)
        byField.set(field, [...(byField.get(field) ?? []), result]);
    }
  }
  return {
    cases: comparisons.length,
    errors: comparisons.length - compared.length,
    roleCount: {
      compared: compared.length,
      matched: compared.filter((comparison) => comparison.roleCount.match)
        .length,
    },
    fields: Object.fromEntries(
      [...byField].map(([field, results]) => [field, summarizeField(results)]),
    ),
  };
}

export type CaseResult = {
  readonly id: string;
  readonly error: string | null;
  readonly actual: readonly ExtractedRole[] | null;
  readonly resolvedPlaces: readonly (readonly ResolvedPlace[])[] | null;
  readonly comparison: CaseComparison | null;
};

export function toActualRole(
  role: ExtractedRole,
  resolvedPlaces: readonly ResolvedPlace[],
): ActualRole {
  const found = role.places.flatMap((place, index) => {
    const resolved = resolvedPlaces[index];
    return resolved === undefined || resolved.status === 'unresolved'
      ? []
      : [{ role: place.role, place: resolved.place }];
  });
  return {
    title: role.title,
    company: role.company,
    hiringParty: role.hiringParty,
    occupationId: role.occupationId,
    suggestedOccupation: role.suggestedOccupation,
    seniority: role.seniority,
    experienceYearsMin: role.experienceYearsMin,
    workplace: role.workplace,
    isRemoteFromAnywhere: found.some(
      (item) => item.role === 'hiring' && item.place.kind === 'anywhere',
    ),
    places: found.flatMap(({ role: placeRole, place }) =>
      place.kind === 'anywhere'
        ? []
        : [{ role: placeRole, key: placeKey(place) }],
    ),
    employmentTypes: role.employmentTypes,
    salaryMin: role.salaryMin,
    salaryMax: role.salaryMax,
    salaryCurrency: role.salaryCurrency,
    salaryPeriod: role.salaryPeriod,
    salaryGross: role.salaryGross,
    equity: role.equity,
    skills: role.skills,
    niceSkills: role.niceSkills,
    languages: role.languages,
    relocation: role.relocation,
    visaSponsorship: role.visaSponsorship,
    responsibilities: role.responsibilities,
    requirements: role.requirements,
    benefits: role.benefits,
  };
}

export const share = (part: number, whole: number): number =>
  whole === 0 ? 0 : part / whole;

export function coverage(
  results: readonly CaseResult[],
  tree: readonly OccupationNode[],
): { readonly innerNodes: number; readonly unresolvedPlaces: number } {
  const roles = results.flatMap((result) => result.actual ?? []);
  const places = results
    .flatMap((result) => (result.resolvedPlaces ?? []).flat())
    .filter(
      (resolved) =>
        resolved.status === 'unresolved' || resolved.place.kind !== 'anywhere',
    );
  return {
    innerNodes: share(
      roles.filter((role) => !isLeaf(tree, role.occupationId)).length,
      roles.length,
    ),
    unresolvedPlaces: share(
      places.filter((resolved) => resolved.status === 'unresolved').length,
      places.length,
    ),
  };
}
