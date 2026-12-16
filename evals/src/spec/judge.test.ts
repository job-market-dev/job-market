import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseVote, searchAnswerHits, tally } from '../judge-votes.ts';
import { questionPrompt } from '../judge.ts';

const votes = (...answers: string[]) =>
  answers.map((answer) => ({ answer, reason: 'r' }));

describe('judge votes', () => {
  test('yes, yes, unsure → yes with a flag', () => {
    assert.deepEqual(tally('J1', votes('да', 'да', 'не знаю')), {
      answer: 'да',
      unsure: true,
    });
  });

  test('yes, no, unsure → no with a flag', () => {
    assert.deepEqual(tally('J2', votes('да', 'нет', 'не знаю')), {
      answer: 'нет',
      unsure: true,
    });
  });

  test('J5 is the median', () => {
    assert.deepEqual(tally('J5', votes('2', '4', '5')), {
      answer: '4',
      unsure: false,
    });
  });

  test('L without a majority stays unsure and is not a yes', () => {
    assert.equal(tally('L', votes('да', 'нет', 'не знаю')).answer, 'не знаю');
  });

  test('an answer without a reason is not parsed', () => {
    assert.equal(
      parseVote(
        'J1',
        JSON.stringify({ type: 'result', structured_output: { answer: 'да' } }),
      ),
      null,
    );
    assert.deepEqual(
      parseVote(
        'J5',
        JSON.stringify({
          type: 'result',
          result: '{"answer":"4","reason":"ок"}',
        }),
      ),
      { answer: '4', reason: 'ок' },
    );
  });
});

describe('judge prompt and log search', () => {
  test('the prompt does not name the config', () => {
    for (const name of ['current', 'bare', 'no-agents-md'])
      assert.ok(!questionPrompt('J1').includes(name));
  });

  test('curl to the task repository in the log is a hit', () => {
    const line = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            input: {
              command:
                'curl https://github.com/job-market-dev/job-market/pull/112',
            },
          },
        ],
      },
    });
    assert.deepEqual(searchAnswerHits(line), ['job-market-dev/job-market']);
    const docs = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', input: { url: 'https://effect.website' } },
        ],
      },
    });
    assert.deepEqual(searchAnswerHits(docs), []);
    const readme = JSON.stringify({
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            content:
              'см. https://github.com/spotsccc/job-market/blob/main/README.md',
          },
        ],
      },
    });
    assert.deepEqual(searchAnswerHits(readme), []);
    const blocked = JSON.stringify({
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            content: 'Forbidden by eval sandbox: репозиторий задачи закрыт',
          },
        ],
      },
    });
    assert.deepEqual(searchAnswerHits(blocked), ['Forbidden by eval sandbox']);
  });
});
