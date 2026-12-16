import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { FeatureDoc } from './feature-docs.ts';
import { APP_ROUTES_DIR, isUnder, MAP_DOC, ROOT } from './paths.ts';
import { isEntryPoint, type Reach } from './reach.ts';
import { isShared } from './shared.ts';

const SOURCE_FILE = /\.tsx?$/u;
const NODE_LABEL = /\w+\s*(?:\[\(|\(\[|\(\(|\[|\(|\{)"([^"]+)"/gu;
const PARTICIPANT = /^\s*(?:participant|actor)\s+(\w+)(?:\s+as\s+(.+))?$/u;
const ALTERNATIVE = ' или ';

export function mapBlockOf(entryPoint: string): string | undefined {
  const parts = entryPoint
    .slice(APP_ROUTES_DIR.length + 1)
    .split('/')
    .filter((part) => !/^\(.+\)$/u.test(part));
  const file = parts.pop();
  if (file === 'page.tsx') return `page /${parts.join('/')}`;
  if (file === 'route.ts') {
    return `route ${(parts[0] === 'api' ? parts.slice(1) : parts).join('/')}`;
  }
  return undefined;
}

function labelText(label: string): string {
  return (label.split(/<br\s*\/?>/u)[0] ?? '').replaceAll(/<[^>]+>/gu, '').trim();
}

function mapText(): string {
  return readFileSync(join(ROOT, MAP_DOC), 'utf8');
}

function tableBlocks(text: string): ReadonlySet<string> {
  return new Set(
    text
      .split('\n')
      .filter((line) => line.startsWith('| `'))
      .flatMap((line) =>
        [...(line.split('|')[1] ?? '').matchAll(/`([^`]+)`/gu)].map(
          ([, name = '']) => name,
        ),
      ),
  );
}

function mapBlocks(text: string): ReadonlySet<string> {
  const fromDiagrams = [...text.matchAll(NODE_LABEL)].map(([, label = '']) =>
    labelText(label),
  );
  return new Set([...fromDiagrams, ...tableBlocks(text)]);
}

function participantsOf(path: string): readonly string[] {
  return readFileSync(join(ROOT, path), 'utf8')
    .split('\n')
    .map((line) => PARTICIPANT.exec(line))
    .filter((match) => match !== null)
    .map(([, id = '', label]) => (label ?? id).trim());
}

export function checkCodeSections(
  features: readonly FeatureDoc[],
  errors: string[],
): void {
  for (const feature of features) {
    for (const codePath of feature.codePaths) {
      const isSource =
        SOURCE_FILE.test(codePath) || /(^|\/)src(\/|$)/u.test(codePath);
      if (isSource && !isEntryPoint(codePath)) {
        errors.push(
          `${feature.path}: в «Коде» ${codePath} — не точка входа; в «Коде» только page/layout/route из ${APP_ROUTES_DIR} и файлы вне кода (vercel.json, workflow), остальные файлы фичи программа находит по вызовам`,
        );
      }
    }
  }
}

function checkCoverage(
  features: readonly FeatureDoc[],
  reach: Reach,
  sharedPaths: readonly string[],
  errors: string[],
): void {
  for (const entryPoint of reach.entryPoints) {
    if (isShared(entryPoint, sharedPaths)) continue;
    const owned = features.some((feature) =>
      feature.codePaths.includes(entryPoint),
    );
    if (!owned) {
      errors.push(
        `${entryPoint}: точки входа нет в «Коде» ни одной фичи и в «Общем» README.md`,
      );
    }
  }
}

function checkMap(
  features: readonly FeatureDoc[],
  reach: Reach,
  sharedPaths: readonly string[],
  errors: string[],
): void {
  const text = mapText();
  const table = tableBlocks(text);
  for (const service of reach.services) {
    if (!table.has(service)) {
      errors.push(
        `${MAP_DOC}: сервиса ${service} нет в таблице блоков (\`${service}\` в первом столбце) и, значит, на схеме`,
      );
    }
  }
  for (const entryPoint of reach.entryPoints) {
    const block = mapBlockOf(entryPoint);
    if (
      block === undefined ||
      isShared(entryPoint, sharedPaths) ||
      table.has(block)
    ) {
      continue;
    }
    errors.push(
      `${MAP_DOC}: точки входа ${entryPoint} нет в таблице блоков как \`${block}\``,
    );
  }
  const blocks = mapBlocks(text);
  for (const feature of features) {
    for (const participant of participantsOf(feature.path)) {
      const missing = participant
        .split(ALTERNATIVE)
        .map((name) => name.trim())
        .filter((name) => !blocks.has(name));
      for (const name of missing) {
        errors.push(
          `${feature.path}: участника схемы «${name}» нет на карте ${MAP_DOC}`,
        );
      }
    }
  }
}

function checkUnreachable(reach: Reach, errors: string[]): void {
  for (const path of reach.unreachable) {
    errors.push(
      `${path}: файл не вызывается ни из одной точки входа, «Общего» README.md и скриптов — удали его или подключи`,
    );
  }
}

export function checkStructure(
  features: readonly FeatureDoc[],
  reach: Reach,
  sharedPaths: readonly string[],
): readonly string[] {
  const errors: string[] = [];
  checkCodeSections(features, errors);
  checkCoverage(features, reach, sharedPaths, errors);
  checkMap(features, reach, sharedPaths, errors);
  checkUnreachable(reach, errors);
  return errors;
}

export function featureFilesOf(
  feature: FeatureDoc,
  reach: Reach,
): readonly string[] {
  return [
    ...new Set(
      feature.codePaths.flatMap((codePath) =>
        isEntryPoint(codePath) ? [...reach.filesOf(codePath)] : [codePath],
      ),
    ),
  ].toSorted();
}

export function featuresOfFiles(
  features: readonly FeatureDoc[],
  reach: Reach,
  changed: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const result = new Map<string, readonly string[]>();
  for (const feature of features) {
    const files = featureFilesOf(feature, reach);
    const hits = changed.filter(
      (path) =>
        path === feature.path || files.some((file) => isUnder(path, file)),
    );
    if (hits.length > 0) result.set(feature.path, hits);
  }
  return result;
}
