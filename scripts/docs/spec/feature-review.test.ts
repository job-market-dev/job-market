import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  type Answer,
  type ChangedLines,
  changedLinesOf,
  findingsOf,
  locateQuote,
  pendingIds,
  type ReviewItem,
  reviewItemsOf,
} from '../feature-review.ts';
import { ROOT } from '../paths.ts';

const EVIDENCE_FILE = 'scripts/docs/spec/fixtures/evidence.txt';
const REPEATED_FILE = 'scripts/docs/spec/fixtures/repeated.txt';

const PAGE = [
  '# Вакансии',
  '',
  'Показывает вакансии.',
  '',
  '## Сценарий',
  '',
  '```mermaid',
  'sequenceDiagram',
  '  participant U as Пользователь',
  '  U->>P: открывает страницу',
  '  alt есть вакансии',
  '  P-->>U: список',
  '  end',
  '```',
  '',
  '## Данные',
  '',
  '| Таблица | Как |',
  '| --- | --- |',
  '| `vacancies` | читает |',
  '',
  '## Правила',
  '',
  '- Показывает только открытые.',
  'Продолжение правила.',
  '',
  '## Код',
  '',
  '- `apps/web/src/app/page.tsx`',
].join('\n');

describe('reviewItemsOf', () => {
  const items = reviewItemsOf('docs/page.md', PAGE);

  test('items are description, diagram messages and branches, data rows and list points', () => {
    assert.deepEqual(
      items.map(({ section, text }) => [section, text]),
      [
        ['описание', 'Показывает вакансии.'],
        ['Сценарий', 'U->>P: открывает страницу'],
        ['Сценарий', 'alt есть вакансии'],
        ['Сценарий', 'P-->>U: список'],
        ['Данные', '| `vacancies` | читает |'],
        ['Правила', '- Показывает только открытые.'],
        ['Код', '- `apps/web/src/app/page.tsx`'],
      ],
    );
  });

  test('item id is page and line', () => {
    assert.equal(items[0]?.id, 'docs/page.md:3');
    assert.equal(items[0]?.line, 3);
  });
});

describe('locateQuote', () => {
  test('finds the lines of a quote ignoring indentation', () => {
    assert.deepEqual(locateQuote(ROOT, { file: EVIDENCE_FILE, quote: '  two\nthree' }), [
      { file: EVIDENCE_FILE, from: 2, to: 3 },
    ]);
  });

  test('a part of a line is enough', () => {
    assert.deepEqual(locateQuote(ROOT, { file: EVIDENCE_FILE, quote: 'hre' }), [
      { file: EVIDENCE_FILE, from: 3, to: 3 },
    ]);
  });

  test('every occurrence of a quote is found', () => {
    assert.deepEqual(locateQuote(ROOT, { file: REPEATED_FILE, quote: 'foo();' }), [
      { file: REPEATED_FILE, from: 1, to: 1 },
      { file: REPEATED_FILE, from: 3, to: 3 },
    ]);
  });

  test('a blank line inside a quote matches a blank line of the file', () => {
    assert.deepEqual(locateQuote(ROOT, { file: REPEATED_FILE, quote: '\nfoo();\n\nbar();\n' }), [
      { file: REPEATED_FILE, from: 3, to: 5 },
    ]);
  });

  test('a blank line inside a quote does not match a non-blank line', () => {
    assert.match(
      String(locateQuote(ROOT, { file: REPEATED_FILE, quote: 'foo();\n\nfoo();' })),
      /нет цитаты «foo\(\);»/u,
    );
  });

  test('quote that is not in the file is an error', () => {
    assert.match(
      String(locateQuote(ROOT, { file: EVIDENCE_FILE, quote: 'four' })),
      /нет цитаты «four»/u,
    );
  });

  test('quote from docs is an error', () => {
    assert.match(
      String(locateQuote(ROOT, { file: 'docs/architecture/README.md', quote: '#' })),
      /это документация/u,
    );
  });

  test('missing file is an error', () => {
    assert.match(String(locateQuote(ROOT, { file: 'nope.ts', quote: 'x' })), /файла nope\.ts нет/u);
  });
});

describe('changedLinesOf', () => {
  const diff = [
    'diff --git a/a.ts b/a.ts',
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1,0 +2,2 @@',
    '+x',
    '+y',
    '@@ -10 +12 @@',
    '-old',
    '+new',
    '@@ -20,2 +21,0 @@',
    '-gone',
    '-gone',
    'diff --git a/b.ts b/b.ts',
    '--- a/b.ts',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-b',
  ].join('\n');

  test('added and replaced lines, and the lines around a deletion', () => {
    assert.deepEqual([...(changedLinesOf(diff).get('a.ts') ?? [])], [2, 3, 12, 21, 22]);
  });

  test('deleted files have no lines', () => {
    assert.equal(changedLinesOf(diff).has('b.ts'), false);
  });
});

describe('pendingIds', () => {
  test('items without a verdict', () => {
    const items = reviewItemsOf('docs/page.md', PAGE);
    const answered = items.slice(1).map((item) => ({
      id: item.id,
      verdict: 'верно' as const,
      evidence: [],
    }));
    assert.deepEqual(pendingIds(items, answered), ['docs/page.md:3']);
  });
});

describe('findingsOf', () => {
  const item: ReviewItem = {
    id: 'docs/page.md:3',
    page: 'docs/page.md',
    line: 3,
    section: 'описание',
    text: 'Показывает вакансии.',
  };
  const two = { file: EVIDENCE_FILE, quote: 'two' };
  const untouched: ChangedLines = new Map();
  const twoChanged: ChangedLines = new Map([[EVIDENCE_FILE, new Set([2])]]);
  const findings = (answer: Answer, changed = untouched) =>
    findingsOf(ROOT, [item], [answer], changed).map(({ level, message }) => [level, message]);

  test('«верно» with a found quote is fine', () => {
    assert.deepEqual(findings({ items: [{ id: item.id, verdict: 'верно', evidence: [two] }] }), []);
  });

  test('item without verdict blocks', () => {
    assert.deepEqual(findings({ items: [] }), [['blocking', 'модель не проверила пункт']]);
  });

  test('verdict from a later answer counts', () => {
    assert.deepEqual(
      findingsOf(
        ROOT,
        [item],
        [{ items: [] }, { items: [{ id: item.id, verdict: 'верно', evidence: [two] }] }],
        untouched,
      ),
      [],
    );
  });

  test('«верно» with a quote that is not found is only a warning', () => {
    assert.deepEqual(
      findings({
        items: [{ id: item.id, verdict: 'верно', evidence: [{ file: EVIDENCE_FILE, quote: 'four' }] }],
      }),
      [['warning', `«верно», но в ${EVIDENCE_FILE} нет цитаты «four»`]],
    );
  });

  test('«верно» without a quote is only a warning', () => {
    assert.deepEqual(findings({ items: [{ id: item.id, verdict: 'верно', evidence: [] }] }), [
      ['warning', '«верно» без цитаты кода'],
    ]);
  });

  test('«неверно» about code the PR changed blocks', () => {
    assert.deepEqual(
      findings(
        { items: [{ id: item.id, verdict: 'неверно', evidence: [two], note: 'не так' }] },
        twoChanged,
      ),
      [['blocking', `неверно: не так (${EVIDENCE_FILE}:2)`]],
    );
  });

  test('«неверно» on a page line the PR changed blocks', () => {
    assert.deepEqual(
      findings(
        { items: [{ id: item.id, verdict: 'неверно', evidence: [two], note: 'не так' }] },
        new Map([['docs/page.md', new Set([3])]]),
      ),
      [['blocking', `неверно: не так (${EVIDENCE_FILE}:2)`]],
    );
  });

  test('«неверно» about code the PR did not touch is old debt', () => {
    assert.deepEqual(
      findings({ items: [{ id: item.id, verdict: 'неверно', evidence: [two], note: 'не так' }] }),
      [['debt', `неверно: не так (${EVIDENCE_FILE}:2)`]],
    );
  });

  test('«неверно» without a found quote blocks: the code is gone', () => {
    assert.deepEqual(
      findings({ items: [{ id: item.id, verdict: 'неверно', evidence: [], note: 'кода нет' }] }),
      [['blocking', 'неверно: кода нет']],
    );
  });

  test('«неверно» with a quote that is not found is old debt', () => {
    assert.deepEqual(
      findings({
        items: [
          {
            id: item.id,
            verdict: 'неверно',
            evidence: [{ file: EVIDENCE_FILE, quote: 'four' }],
            note: 'не так',
          },
        ],
      }),
      [['debt', `неверно: не так (в ${EVIDENCE_FILE} нет цитаты «four»)`]],
    );
  });

  test('«неверно» blocks when the PR changed any occurrence of the quote', () => {
    assert.deepEqual(
      findings(
        {
          items: [
            {
              id: item.id,
              verdict: 'неверно',
              evidence: [{ file: REPEATED_FILE, quote: 'foo();' }],
              note: 'не так',
            },
          ],
        },
        new Map([[REPEATED_FILE, new Set([3])]]),
      ),
      [['blocking', `неверно: не так (${REPEATED_FILE}:1, ${REPEATED_FILE}:3)`]],
    );
  });

  const verified = { id: item.id, verdict: 'верно' as const, evidence: [two] };

  test('gap in code the PR changed blocks', () => {
    assert.deepEqual(
      findings(
        { items: [verified], missing: [{ page: item.page, note: 'нет ветки', evidence: [two] }] },
        twoChanged,
      ),
      [['blocking', `нет на странице: нет ветки (${EVIDENCE_FILE}:2)`]],
    );
  });

  test('gap in code the PR did not touch is old debt', () => {
    assert.deepEqual(
      findings({ items: [verified], missing: [{ page: item.page, note: 'нет ветки', evidence: [two] }] }),
      [['debt', `нет на странице: нет ветки (${EVIDENCE_FILE}:2)`]],
    );
  });
});
