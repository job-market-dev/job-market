import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { descriptionMarkdown } from './description-markdown.ts';

describe('descriptionMarkdown', () => {
  test('headings and list items become Markdown, bold stays', () => {
    assert.equal(
      descriptionMarkdown(
        '<h2>About</h2><ul><li><strong>Go</strong> 3+</li></ul>',
      ),
      '## About\n\n- **Go** 3+',
    );
  });

  test('two paragraphs are split by one empty line', () => {
    assert.equal(
      descriptionMarkdown('<p>First</p>\n<p>Second</p>'),
      'First\n\nSecond',
    );
  });

  test('a link keeps its address', () => {
    assert.equal(
      descriptionMarkdown(
        '<p>Apply <a href="https://wrike.com/careers" target="_blank">here</a></p>',
      ),
      'Apply [here](https://wrike.com/careers)',
    );
  });

  test('div, span and img are removed, their text stays', () => {
    assert.equal(
      descriptionMarkdown(
        '<div class="intro"><span>Remote</span><img src="https://x/y.png"> first</div>',
      ),
      'Remote first',
    );
  });

  test('a paragraph inside a list item stays on the item line', () => {
    assert.equal(
      descriptionMarkdown('<ul><li><p>Go 3+</p></li><li><p>SQL</p></li></ul>'),
      '- Go 3+\n- SQL',
    );
  });

  test('a second paragraph inside a list item starts a new paragraph', () => {
    assert.equal(
      descriptionMarkdown('<ul><li><p>Первый</p><p>Второй</p></li></ul>'),
      '- Первый\n\nВторой',
    );
  });

  test('entities are decoded once, after the tags are parsed', () => {
    assert.equal(descriptionMarkdown('<p>R&amp;D</p>'), 'R&D');
    assert.equal(descriptionMarkdown('<p>a &lt; b</p>'), 'a < b');
  });
});
