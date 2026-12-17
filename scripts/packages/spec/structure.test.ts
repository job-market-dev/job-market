import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  importProblems,
  namespaceOf,
  schemaTypeProblems,
} from '../structure.ts';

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
