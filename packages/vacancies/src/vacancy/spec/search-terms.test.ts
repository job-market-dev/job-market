import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { searchTerms } from '../internal/search-terms.ts';

describe('searchTerms', () => {
  test('`+` и `#` в конце слова после буквы пишутся словами', () => {
    assert.equal(
      searchTerms('C++, c#, F# и Notepad++. 5+ years, 18+', 'text'),
      'Cplusplus, csharp, Fsharp и Notepadplusplus. 5+ years, 18+',
    );
  });

  test('точка в начале слова пишется словом', () => {
    assert.equal(searchTerms('.NET Core, .net', 'text'), 'dotNET Core, dotnet');
  });

  test('слово с точкой или косой чертой между буквами добавляется частями', () => {
    assert.equal(
      searchTerms('React.js, CI/CD и PL/SQL', 'text'),
      'React.js React js, CI/CD CI CD и PL/SQL PL SQL',
    );
  });

  test('ссылки со схемой или www., почта и числа не трогаются, голый домен делится', () => {
    assert.equal(
      searchTerms(
        'https://example.com/c++ www.example.com a@b.com 3.12 example.com',
        'text',
      ),
      'https://example.com/c++ www.example.com a@b.com 3.12 example.com example com',
    );
  });

  test('в запросе синтаксис сохраняется, части слова — только внутри кавычек', () => {
    assert.equal(
      searchTerms('-c++ "c++ developer" react.js -ci/cd', 'query'),
      '-cplusplus "cplusplus developer" react.js -ci/cd',
    );
    assert.equal(
      searchTerms('"react.js developer" or -.net', 'query'),
      '"react.js react js developer" or -dotnet',
    );
  });
});
