import assert from 'node:assert/strict';

import { Classifier } from '@job-market/classifier';
import type { Classification } from '@job-market/classifier';
import {
  companies,
  companyKeys,
  Db,
  publications,
  sources,
} from '@job-market/db';
import type { PublicationRow } from '@job-market/db';
import { Enricher } from '@job-market/enricher';
import type { Enrichment } from '@job-market/enricher';
import { Extractor } from '@job-market/extractor';
import type { ExtractedRole } from '@job-market/extractor';
import type { PublicationForModel } from '@job-market/publication-text';
import { eq, inArray, like } from 'drizzle-orm';
import { Effect, Exit, Layer } from 'effect';

import type { ConnectorId, DrainSource, MinePublication } from './contract.ts';

export function extractedRole(
  overrides: Partial<ExtractedRole> = {},
): ExtractedRole {
  return {
    schemaVersion: 2,
    title: 'Product Manager',
    company: null,
    companyUrl: null,
    hiringParty: 'unknown',
    occupationId: 'it',
    suggestedOccupation: null,
    seniority: 'senior',
    experienceYearsMin: null,
    workplace: 'remote',
    employmentTypes: [],
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    salaryRaw: null,
    salaryGross: null,
    equity: null,
    skills: [],
    niceSkills: [],
    languages: [],
    relocation: null,
    visaSponsorship: null,
    apply: { urls: [], emails: [], directMessage: false },
    summary: 'Вести продукт.',
    responsibilities: [],
    requirements: [],
    benefits: [],
    places: [],
    ...overrides,
  };
}

export async function onTestDb<A, E>(
  query: (db: Db['Service']) => Effect.Effect<A, E, Db>,
): Promise<A> {
  return Effect.runPromise(Db.use(query).pipe(Effect.provide(Db.layer)));
}

export async function addSource(
  prefix: string,
  options: {
    readonly connector?: ConnectorId;
    readonly config?: Readonly<Record<string, unknown>>;
  } = {},
): Promise<string> {
  const [source] = await onTestDb((db) =>
    db
      .insert(sources)
      .values({
        connector: options.connector ?? 'greenhouse',
        key: `${prefix}acme`,
        platform: 'geekjobs',
        name: prefix,
        config: options.config ?? {},
      })
      .returning({ id: sources.id }),
  );
  assert.ok(source !== undefined);
  return source.id;
}

export async function removeRows(prefix: string): Promise<void> {
  await onTestDb((db) =>
    Effect.gen(function* () {
      yield* db
        .delete(publications)
        .where(like(publications.externalId, `${prefix}%`));
      yield* db.delete(sources).where(like(sources.key, `${prefix}%`));
      const found = yield* db
        .select({ id: companies.id })
        .from(companies)
        .where(like(companies.name, `${prefix}%`));
      const ids = found.map((company) => company.id);
      if (ids.length === 0) return;
      yield* db.delete(companyKeys).where(inArray(companyKeys.companyId, ids));
      yield* db.delete(companies).where(inArray(companies.id, ids));
    }),
  );
}

export async function publicationRow(id: string): Promise<PublicationRow> {
  const [found] = await onTestDb((db) =>
    db.select().from(publications).where(eq(publications.id, id)),
  );
  assert.ok(found !== undefined, `publication ${id} is not written`);
  return found;
}

export const testDbLayer = Layer.orDie(Db.layer);

export type FakeExtractor = {
  readonly layer: Layer.Layer<Extractor>;
  readonly calls: readonly PublicationForModel[];
};

export type FakeClassifier = {
  readonly layer: Layer.Layer<Classifier>;
  readonly calls: readonly PublicationForModel[];
};

export function fakeClassifier(answer: Classification): FakeClassifier {
  const calls: PublicationForModel[] = [];
  const layer = Layer.succeed(Classifier, {
    classify: (publication: PublicationForModel) =>
      Effect.sync(() => {
        calls.push(publication);
        return answer;
      }),
  });
  return { layer, calls };
}

export function fakeExtractor(roles: readonly ExtractedRole[]): FakeExtractor {
  const calls: PublicationForModel[] = [];
  const layer = Layer.succeed(Extractor, {
    extract: (publication: PublicationForModel) =>
      Effect.sync(() => {
        calls.push(publication);
        return [...roles];
      }),
  });
  return { layer, calls };
}

export function fakeEnricher(
  enrich: (text: string) => Enrichment = (text) => ({ text, links: [] }),
): Layer.Layer<Enricher> {
  return Layer.succeed(Enricher, {
    enrich: (texts: readonly string[]) =>
      Effect.succeed(texts.map((text) => enrich(text))),
  });
}

export async function succeeded<A, E>(effect: Effect.Effect<A, E>): Promise<A> {
  const exit = await Effect.runPromiseExit(effect);
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

export async function sourceRow(id: string): Promise<DrainSource> {
  const [found] = await onTestDb((db) =>
    db.select().from(sources).where(eq(sources.id, id)),
  );
  assert.ok(found !== undefined, `source ${id} is not written`);
  return found;
}

export function minePublication(
  row: PublicationRow,
  author: MinePublication['author'] = null,
): MinePublication {
  return {
    id: row.id,
    connector: row.connector,
    content: row.content,
    postedAt: row.postedAt,
    author,
  };
}
