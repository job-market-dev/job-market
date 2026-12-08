import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { Db } from '@job-market/db';
import { resolvePlaces } from '@job-market/geo/server';
import { Effect, Layer, Schema } from 'effect';

import {
  AiGatewayClientLive,
  EXTRACTOR_MODEL_ID,
  Extractor,
  ExtractorModelLive,
} from '../src/extractor.ts';
import { OccupationTree } from '../src/occupation-tree.ts';
import type { OccupationNode } from '../src/occupations.ts';
import { loadCases, loadOccupations } from './cases.ts';
import type { EvalCase } from './cases.ts';
import {
  compareCase,
  coverage,
  share,
  summarize,
  toActualRole,
} from './compare.ts';
import type { CaseComparison, CaseResult, Summary } from './compare.ts';

const CONCURRENCY = 5;

type Score = { readonly matched: number; readonly compared: number };

const scoreSchema = Schema.Struct({
  matched: Schema.Number,
  compared: Schema.Number,
});

const baseReportSchema = Schema.Struct({
  summary: Schema.Struct({
    roleCount: scoreSchema,
    fields: Schema.Record(Schema.String, scoreSchema),
  }),
});

type Base = (typeof baseReportSchema.Type)['summary'];

function oneLineMessage(error: {
  readonly message: string;
  readonly cause: unknown;
}): string {
  const message =
    error.cause instanceof Error
      ? `${error.message}: ${error.cause.message}`
      : error.message;
  // oxlint-disable-next-line no-control-regex -- убираем ANSI-коды цвета из сообщений провайдера
  return (message.split('\n')[0] ?? '').replaceAll(/\u001B\[\d+m/gu, '');
}

const runCase = Effect.fn('runCase')(function* (
  evalCase: EvalCase,
  tree: readonly OccupationNode[],
) {
  const extractor = yield* Extractor;
  const actual = yield* extractor.extract(evalCase.publication);
  const resolvedPlaces = yield* Effect.forEach(actual, (role) =>
    resolvePlaces(role.places),
  );
  const roles = actual.flatMap((role, index) => {
    const resolved = resolvedPlaces[index];
    return resolved === undefined ? [] : [toActualRole(role, resolved)];
  });
  return {
    id: evalCase.id,
    error: null,
    actual,
    resolvedPlaces,
    comparison: compareCase(tree, evalCase.expected, roles),
  } satisfies CaseResult;
});

function runCases(
  cases: readonly EvalCase[],
  tree: readonly OccupationNode[],
): Effect.Effect<readonly CaseResult[], never, Extractor | Db> {
  return Effect.forEach(
    cases,
    (evalCase) =>
      runCase(evalCase, tree).pipe(
        Effect.catch((error) =>
          Effect.succeed({
            id: evalCase.id,
            error: oneLineMessage(error),
            actual: null,
            resolvedPlaces: null,
            comparison: null,
          } satisfies CaseResult),
        ),
      ),
    { concurrency: CONCURRENCY },
  );
}

const percent = (value: number): string => `${(value * 100).toFixed(0)}%`;

function scoreLine(
  name: string,
  score: Score,
  base: Score | undefined,
): string {
  const ratio = share(score.matched, score.compared);
  const diff =
    base === undefined || base.compared === 0
      ? undefined
      : ratio - base.matched / base.compared;
  const delta =
    diff === undefined ? '' : ` (${diff >= 0 ? '+' : ''}${percent(diff)})`;
  return `${name.padEnd(22)} ${percent(ratio).padStart(4)}${delta.padEnd(8)} ${String(score.matched)}/${String(score.compared)}`;
}

function printSummary(summary: Summary, base: Base | undefined): void {
  console.log(
    `\nСлучаев ${String(summary.cases)} · ошибок ${String(summary.errors)}\n`,
  );
  console.log(scoreLine('число ролей', summary.roleCount, base?.roleCount));
  for (const [field, total] of Object.entries(summary.fields)) {
    const parts = [scoreLine(field, total, base?.fields[field])];
    if (total.precision !== undefined && total.recall !== undefined) {
      parts.push(
        `P ${total.precision.toFixed(2)} R ${total.recall.toFixed(2)}`,
      );
    }
    if (total.drift !== undefined) {
      const { ancestor, descendant, other_branch: otherBranch } = total.drift;
      parts.push(
        `к предку ${String(ancestor)}, к потомку ${String(descendant)}, другая ветка ${String(otherBranch)}`,
      );
    }
    console.log(parts.join(' · '));
  }
}

function mismatches(comparison: CaseComparison): readonly string[] {
  const { roleCount } = comparison;
  const lines = roleCount.match
    ? []
    : [
        `ролей: ждали ${String(roleCount.expected)}, получили ${String(roleCount.actual)}`,
      ];
  for (const [index, role] of comparison.roles.entries()) {
    for (const [field, result] of Object.entries(role)) {
      if (!result.match) {
        lines.push(
          `роль ${String(index)} ${field}: ждали ${JSON.stringify(result.expected)}, получили ${JSON.stringify(result.actual)}`,
        );
      }
    }
  }
  return lines;
}

function printMismatches(results: readonly CaseResult[]): void {
  console.log('\nРасхождения');
  for (const result of results) {
    const lines =
      result.error === null
        ? result.comparison === null
          ? []
          : mismatches(result.comparison)
        : [`ошибка — ${result.error}`];
    if (lines.length > 0) {
      console.log(
        `  ${result.id}\n${lines.map((line) => `    ${line}`).join('\n')}`,
      );
    }
  }
}

const { values } = parseArgs({
  options: {
    case: { type: 'string', multiple: true },
    compare: { type: 'string' },
  },
});

const occupations = loadOccupations();
const allCases = loadCases(occupations);
const wanted = values.case ?? [];
const unknown = wanted.filter(
  (id) => !allCases.some((evalCase) => evalCase.id === id),
);
if (unknown.length > 0) {
  throw new Error(`Нет случаев: ${unknown.join(', ')}`);
}
const cases =
  wanted.length === 0
    ? allCases
    : allCases.filter((evalCase) => wanted.includes(evalCase.id));
const base =
  values.compare === undefined
    ? undefined
    : Schema.decodeUnknownSync(baseReportSchema)(
        JSON.parse(readFileSync(values.compare, 'utf8')),
      ).summary;

const EvalLive = Extractor.layerWithoutDependencies.pipe(
  Layer.provide(ExtractorModelLive),
  Layer.provide(AiGatewayClientLive),
  Layer.provide(
    Layer.succeed(
      OccupationTree,
      OccupationTree.of({ load: Effect.succeed(occupations) }),
    ),
  ),
  Layer.provideMerge(Db.layer),
);

console.log(
  `Модель ${EXTRACTOR_MODEL_ID} · случаев ${String(cases.length)} · по ${String(CONCURRENCY)} одновременно`,
);
const results = await Effect.runPromise(
  runCases(cases, occupations).pipe(Effect.provide(EvalLive)),
);
const summary = summarize(results.map((result) => result.comparison));
const { innerNodes, unresolvedPlaces } = coverage(results, occupations);
printMismatches(results);
printSummary(summary, base);
console.log(
  `\nВакансий на внутренних узлах ${percent(innerNodes)} · мест не распознано ${percent(unresolvedPlaces)}`,
);

const createdAt = new Date().toISOString();
const reportsDir = new URL('reports/', import.meta.url);
mkdirSync(reportsDir, { recursive: true });
const reportUrl = new URL(
  `${createdAt.replaceAll(':', '-').replace(/\.\d+Z$/u, '')}.json`,
  reportsDir,
);
const report = {
  createdAt,
  model: EXTRACTOR_MODEL_ID,
  summary,
  coverage: { innerNodes, unresolvedPlaces },
  cases: results,
};
writeFileSync(reportUrl, `${JSON.stringify(report, null, 2)}\n`);
console.log(`\nОтчёт ${reportUrl.pathname}`);
