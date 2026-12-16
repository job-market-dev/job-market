import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  evidenceError,
  problemsOf,
  type ReviewItem,
  reviewItemsOf,
} from '../feature-review.ts';
import { ROOT } from '../paths.ts';

const EVIDENCE_FILE = 'scripts/docs/spec/fixtures/evidence.txt';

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

describe('evidenceError', () => {
  test('existing lines are valid evidence', () => {
    assert.equal(evidenceError(ROOT, `${EVIDENCE_FILE}:2-3`), undefined);
    assert.equal(evidenceError(ROOT, `${EVIDENCE_FILE}:1`), undefined);
  });

  test('evidence without a line is an error', () => {
    assert.match(evidenceError(ROOT, EVIDENCE_FILE) ?? '', /не в форме путь:строка/u);
  });

  test('evidence in docs is an error', () => {
    assert.match(
      evidenceError(ROOT, 'docs/architecture/README.md:1') ?? '',
      /ведёт в документацию/u,
    );
  });

  test('missing file is an error', () => {
    assert.match(evidenceError(ROOT, 'nope.ts:1') ?? '', /файла nope\.ts нет/u);
  });

  test('lines outside the file or reversed range are errors', () => {
    assert.match(evidenceError(ROOT, `${EVIDENCE_FILE}:9`) ?? '', /нет строк 9–9/u);
    assert.match(evidenceError(ROOT, `${EVIDENCE_FILE}:0`) ?? '', /нет строк 0–0/u);
    assert.match(evidenceError(ROOT, `${EVIDENCE_FILE}:3-2`) ?? '', /нет строк 3–2/u);
  });
});

describe('problemsOf', () => {
  const item: ReviewItem = {
    id: 'docs/page.md:3',
    page: 'docs/page.md',
    line: 3,
    section: 'описание',
    text: 'Показывает вакансии.',
  };
  const messagesOf = (
    verdicts: Parameters<typeof problemsOf>[2],
  ): readonly string[] =>
    problemsOf(ROOT, [item], verdicts).map(({ message }) => message);

  test('«верно» with valid evidence is fine', () => {
    assert.deepEqual(
      messagesOf([{ id: item.id, verdict: 'верно', evidence: [`${EVIDENCE_FILE}:1`] }]),
      [],
    );
  });

  test('item without verdict is a problem', () => {
    assert.deepEqual(messagesOf([]), ['пункт не проверен: нет вердикта']);
  });

  test('two verdicts for one item is a problem', () => {
    const verdict = { id: item.id, verdict: 'верно' as const, evidence: [`${EVIDENCE_FILE}:1`] };
    assert.deepEqual(messagesOf([verdict, verdict]), ['у пункта несколько вердиктов']);
  });

  test('«неверно» is a problem with its note and evidence', () => {
    assert.deepEqual(
      messagesOf([
        { id: item.id, verdict: 'неверно', evidence: [`${EVIDENCE_FILE}:2`], note: 'не так' },
      ]),
      [`неверно: не так (${EVIDENCE_FILE}:2)`],
    );
  });

  test('«верно» without evidence is a problem', () => {
    assert.deepEqual(messagesOf([{ id: item.id, verdict: 'верно', evidence: [] }]), [
      '«верно» без ссылки на код',
    ]);
  });

  test('«верно» with broken evidence reports each broken link', () => {
    assert.deepEqual(
      messagesOf([
        { id: item.id, verdict: 'верно', evidence: [`${EVIDENCE_FILE}:1`, 'nope.ts:1'] },
      ]),
      ['«верно», но файла nope.ts нет'],
    );
  });
});
