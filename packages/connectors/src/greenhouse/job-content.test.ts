import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { greenhouseJob } from './fake-greenhouse.test-utils.ts';
import { jobContent } from './job-content.ts';

const encoded = (html: string): string =>
  html.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const content = (html: string): string =>
  jobContent(
    greenhouseJob({ content: encoded(html), location: null, departments: [] }),
  );

describe('jobContent', () => {
  test('an entity inside the encoded HTML is decoded once more', () => {
    assert.equal(
      content('<p>We&#39;re hiring</p>'),
      "# Account Development Manager\n\nWe're hiring",
    );
  });
});
