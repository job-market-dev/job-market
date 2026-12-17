import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { join } from 'node:path';

import {
  importProblems,
  namespaceOf,
  packageProblems,
  schemaTypeProblems,
} from '../structure.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures');

function problemsOf(name: string): readonly string[] {
  return packageProblems(FIXTURES, name);
}

function assertOneProblem(name: string, fragment: string): void {
  const problems = problemsOf(name);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0] ?? '', new RegExp(fragment, 'u'));
}

const TEMPLATES = new Set(['vacancies', 'provider-feeds']);

describe('namespaceOf', () => {
  test('namespace is the package name in PascalCase', () => {
    assert.equal(namespaceOf('vacancies'), 'Vacancies');
    assert.equal(namespaceOf('provider-feeds'), 'ProviderFeeds');
  });
});

describe('importProblems', () => {
  test('only the package namespace is imported', () => {
    assert.deepEqual(
      importProblems(
        'a.ts',
        "import { Vacancies } from '@job-market/vacancies';\nimport type { Vacancies } from '@job-market/vacancies/client';",
        TEMPLATES,
      ),
      [],
    );
  });

  test('named imports and renames are problems', () => {
    assert.equal(
      importProblems(
        'a.ts',
        "import { CurrencyRates, Vacancies } from '@job-market/vacancies';\nimport { Vacancies as V } from '@job-market/vacancies';",
        TEMPLATES,
      ).length,
      2,
    );
  });

  test('infrastructure packages are not checked', () => {
    assert.deepEqual(
      importProblems(
        'a.ts',
        "import { Db } from '@job-market/database';",
        TEMPLATES,
      ),
      [],
    );
  });
});

describe('schemaTypeProblems', () => {
  test('every exported schema has a type with the same name', () => {
    assert.deepEqual(
      schemaTypeProblems(
        'vacancy/schemas.ts',
        'export const Salary = Schema.Struct({});\nexport type Salary = typeof Salary.Type;',
      ),
      [],
    );
  });

  test('a schema without the type is a problem', () => {
    assert.equal(
      schemaTypeProblems(
        'vacancy/schemas.ts',
        'export const Salary = Schema.Struct({});\nexport const Grade = Schema.String;\nexport type Grade = typeof Grade.Type;',
      ).length,
      1,
    );
  });
});

describe('packageProblems', () => {
  test('a package by the template has no problems', () => {
    assert.deepEqual(problemsOf('good'), []);
  });

  test('a file that is neither a service nor a category and an unknown folder', () => {
    const problems = problemsOf('extra-file');
    assert.equal(problems.length, 2, problems.join('\n'));
    assert.ok(problems.some((problem) => problem.includes('thing/helper.ts')));
    assert.ok(problems.some((problem) => problem.includes('thing/utils/')));
  });

  test('a category before a service in api.ts', () => {
    assertOneProblem('wrong-order', 'порядок');
  });

  test('a service in client-api.ts', () => {
    assertOneProblem('service-in-client', 'сервис браузеру не отдают');
  });

  test('client.ts without client-api.ts', () => {
    assertOneProblem('client-without-api', 'только вместе');
  });

  test('an extra key in package.json exports', () => {
    assertOneProblem('extra-exports', 'exports');
  });

  test('a schema without a type of the same name', () => {
    assertOneProblem('schema-without-type', 'нет типа');
  });

  test('index.ts that is not one export * as line', () => {
    assertOneProblem('bad-index', 'index.ts');
  });
});
