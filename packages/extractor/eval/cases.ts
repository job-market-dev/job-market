import { readdirSync, readFileSync } from 'node:fs';

import {
  CONNECTORS,
  EMPLOYMENT_TYPES,
  HIRING_PARTIES,
  LANGUAGE_LEVELS,
  LOCATION_ROLES,
  SALARY_PERIODS,
  SENIORITIES,
  WORKPLACES,
} from '@job-market/db/values';
import { parsePlaceKey } from '@job-market/geo';
import { Schema } from 'effect';

import type { OccupationNode } from '../src/occupations.ts';

const EVAL_DIR = new URL('./', import.meta.url);
const STRICT = { onExcessProperty: 'error' } as const;

const snapshotSchema = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    parent_id: Schema.NullOr(Schema.String),
    name: Schema.String,
    description: Schema.String,
    archived: Schema.Boolean,
  }),
);

const expectedRoleSchema = Schema.Struct({
  title: Schema.String,
  company: Schema.NullOr(Schema.String),
  hiringParty: Schema.Literals(HIRING_PARTIES),
  occupationId: Schema.String,
  suggestedOccupation: Schema.Boolean,
  seniority: Schema.NullOr(Schema.Literals(SENIORITIES)),
  experienceYearsMin: Schema.NullOr(Schema.Int),
  workplace: Schema.NullOr(Schema.Literals(WORKPLACES)),
  isRemoteFromAnywhere: Schema.Boolean,
  places: Schema.Array(
    Schema.Struct({
      role: Schema.Literals(LOCATION_ROLES),
      key: Schema.String,
    }),
  ),
  employmentTypes: Schema.Array(Schema.Literals(EMPLOYMENT_TYPES)),
  salaryMin: Schema.NullOr(Schema.Number),
  salaryMax: Schema.NullOr(Schema.Number),
  salaryCurrency: Schema.NullOr(Schema.String),
  salaryPeriod: Schema.NullOr(Schema.Literals(SALARY_PERIODS)),
  salaryGross: Schema.NullOr(Schema.Boolean),
  equity: Schema.NullOr(Schema.Boolean),
  skills: Schema.Array(Schema.String),
  niceSkills: Schema.Array(Schema.String),
  languages: Schema.Array(
    Schema.Struct({
      code: Schema.String,
      level: Schema.NullOr(Schema.Literals(LANGUAGE_LEVELS)),
    }),
  ),
  relocation: Schema.NullOr(Schema.Boolean),
  visaSponsorship: Schema.NullOr(Schema.Boolean),
  responsibilities: Schema.Boolean,
  requirements: Schema.Boolean,
  benefits: Schema.Boolean,
});

const caseSchema = Schema.Struct({
  id: Schema.String,
  source: Schema.String,
  why: Schema.String,
  publication: Schema.Struct({
    connector: Schema.Literals(CONNECTORS),
    content: Schema.String,
    postedAt: Schema.DateFromString,
    author: Schema.NullOr(
      Schema.Struct({
        name: Schema.String,
        url: Schema.String,
        headline: Schema.NullOr(Schema.String),
      }),
    ),
  }),
  expected: Schema.Array(expectedRoleSchema),
});

export type EvalCase = typeof caseSchema.Type;

function readJson(url: URL): unknown {
  return JSON.parse(readFileSync(url, 'utf8'));
}

export function loadOccupations(): readonly OccupationNode[] {
  return Schema.decodeUnknownSync(snapshotSchema)(
    readJson(new URL('occupations.json', EVAL_DIR)),
    STRICT,
  ).map((node) => ({
    id: node.id,
    parentId: node.parent_id,
    name: node.name,
    description: node.description,
    archived: node.archived,
  }));
}

function decodeCase(file: string, json: unknown): EvalCase {
  try {
    return Schema.decodeUnknownSync(caseSchema)(json, STRICT);
  } catch (error) {
    throw new Error(`Case ${file} is invalid`, { cause: error });
  }
}

function problemsOf(
  evalCase: EvalCase,
  file: string,
  occupationIds: ReadonlySet<string>,
): readonly string[] {
  return [
    ...(evalCase.id === file.replace(/\.json$/u, '')
      ? []
      : ['id differs from the file name']),
    ...evalCase.expected.flatMap((role) => [
      ...(occupationIds.has(role.occupationId)
        ? []
        : [`unknown occupation ${role.occupationId}`]),
      ...role.places
        .filter((place) => parsePlaceKey(place.key) === undefined)
        .map((place) => `bad place key ${place.key}`),
    ]),
  ];
}

export function loadCases(
  occupations: readonly OccupationNode[],
): readonly EvalCase[] {
  const occupationIds = new Set(occupations.map((node) => node.id));
  const dir = new URL('cases/', EVAL_DIR);
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .toSorted()
    .map((file) => {
      const evalCase = decodeCase(file, readJson(new URL(file, dir)));
      const problems = problemsOf(evalCase, file, occupationIds);
      if (problems.length > 0) {
        throw new Error(`Case ${file}: ${problems.join('; ')}`);
      }
      return evalCase;
    });
}
