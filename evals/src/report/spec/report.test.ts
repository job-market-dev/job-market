import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';

import { buildReport, missingTrials, type ReportData } from '../report.ts';
import { compactTranscript } from '../transcript.ts';
import type { TrialDetail } from '../trials.ts';
import {
  buildFixtureRepo,
  fixtureRunId,
  type FixtureRepo,
} from './report.test-utils.ts';

function readTrial(out: string, file: string): TrialDetail {
  const context: { window: { EVAL_TRIALS: Record<string, TrialDetail> } } = {
    window: { EVAL_TRIALS: {} },
  };
  runInNewContext(readFileSync(join(out, file), 'utf8'), context);
  const [detail] = Object.values(context.window.EVAL_TRIALS);
  assert.ok(detail);
  return structuredClone(detail);
}

describe('buildReport', () => {
  let fixture: FixtureRepo;
  let out: string;
  let data: ReportData;

  before(() => {
    fixture = buildFixtureRepo();
    out = mkdtempSync(join(tmpdir(), 'evals-report-out-'));
    data = buildReport({
      repo: fixture.dir,
      runId: fixtureRunId,
      out,
      fetch: false,
      expected: [
        { task: '112', config: 'current', repeat: 1 },
        {
          task: '112',
          config: 'current',
          repeat: 2,
          job_url: 'https://example.com/job/2',
        },
      ],
      labels: [],
    });
  });

  after(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  });

  function detailOf(task: string, config: string): TrialDetail {
    const trial = data.trials.find(
      (item) => item.task === task && item.config === config,
    );
    assert.ok(trial);
    return readTrial(out, trial.file);
  }

  it('находит все прогоны и отсутствующие по плану', () => {
    assert.deepEqual(
      data.trials.map((trial) => trial.id),
      [
        `${fixtureRunId}/109/bare/1`,
        `${fixtureRunId}/109/current/1`,
        `${fixtureRunId}/112/bare/1`,
        `${fixtureRunId}/112/current/1`,
      ],
    );
    assert.deepEqual(data.missing, [
      {
        task: '112',
        config: 'current',
        repeat: 2,
        job_url: 'https://example.com/job/2',
      },
    ]);
  });

  it('.eval/ нет в диффах', () => {
    for (const trial of data.trials) {
      const detail = readTrial(out, trial.file);
      const paths = [...detail.diffs.base, ...detail.diffs.reference].map(
        (file) => file.path,
      );
      assert.ok(paths.length > 0);
      assert.ok(
        paths.every((path) => !path.startsWith('.eval/')),
        paths.join(', '),
      );
    }
  });

  it('против base — только вклад агента, без слоя конфига', () => {
    const detail = detailOf('112', 'bare');
    assert.deepEqual(
      detail.diffs.base.map((file) => [file.path, file.status]),
      [
        ['packages/api-boards/src/board-pipeline.ts', 'modified'],
        ['packages/api-boards/src/claim-due-boards.ts', 'added'],
        ['packages/api-boards/src/poll-retry.test.ts', 'added'],
      ],
    );
  });

  it('файлы против эталона — объединение изменённых агентом и эталоном', () => {
    const detail = detailOf('109', 'bare');
    assert.deepEqual(
      detail.diffs.reference.map((file) => file.path),
      ['apps/web/src/currency-debug.ts', 'apps/web/src/currency.ts'],
    );
    const same = detailOf('112', 'current');
    assert.deepEqual(same.diffs.reference, []);
  });

  it('кладёт тексты обеих сторон для «весь файл»', () => {
    const file = detailOf('109', 'current').diffs.base[0];
    assert.ok(file);
    assert.match(file.before ?? '', /return `\$\{amount\} ₽`/u);
    assert.match(file.after ?? '', /currency === 'USD'/u);
    assert.match(file.patch, /^@@ /mu);
  });

  it('пишет страницу, копию diff2html и данные', () => {
    for (const name of [
      'index.html',
      'app.js',
      'style.css',
      'aggregate.js',
      'vendor/diff2html-ui.min.js',
      'vendor/diff2html.min.css',
      'data/report.js',
    ]) {
      assert.ok(existsSync(join(out, name)), name);
    }
    const aggregate = readFileSync(join(out, 'aggregate.js'), 'utf8');
    assert.doesNotMatch(aggregate, /^export /mu);
    const context: { window: { EVAL_DATA?: ReportData } } = { window: {} };
    runInNewContext(readFileSync(join(out, 'data/report.js'), 'utf8'), context);
    assert.equal(context.window.EVAL_DATA?.runId, fixtureRunId);
  });
});

describe('missingTrials', () => {
  it('ячейка без ref попадает в «нет данных» со ссылкой на лог', () => {
    assert.deepEqual(
      missingTrials(
        [{ task: '112', config: 'bare', repeat: 1 }],
        [
          { task: '112', config: 'bare', repeat: 1 },
          { task: '109', config: 'bare', repeat: 1, job_url: 'u' },
        ],
      ),
      [{ task: '109', config: 'bare', repeat: 1, job_url: 'u' }],
    );
  });
});

describe('compactTranscript', () => {
  it('оставляет текст, вызовы инструментов, обрезанные результаты и итог', () => {
    const lines = [
      { type: 'system', subtype: 'init', model: 'claude-opus-5-5' },
      {
        type: 'assistant',
        message: {
          content: [
            { type: 'text', text: 'Читаю.' },
            { type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' } },
          ],
        },
      },
      {
        type: 'user',
        message: {
          content: [{ type: 'tool_result', content: 'x'.repeat(5000) }],
        },
      },
      {
        type: 'result',
        num_turns: 3,
        total_cost_usd: 0.5,
        duration_ms: 60_000,
        result: 'Готово.',
      },
    ];
    const entries = compactTranscript(
      lines.map((line) => JSON.stringify(line)).join('\n'),
    );
    assert.deepEqual(
      entries.map((entry) => [entry.kind, entry.title]),
      [
        ['init', 'старт'],
        ['text', 'агент'],
        ['tool', 'Read'],
        ['tool_result', 'результат'],
        ['result', 'итог'],
      ],
    );
    assert.ok((entries[3]?.text.length ?? 0) < 2000);
    assert.match(entries[4]?.text ?? '', /ходов: 3/u);
  });
});
