// Structured data: text from a notice or paper can never close its <script> tag.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { jsonLdHtml } from '../lib/json-ld';

test('a closing tag inside a title stays inside the data', () => {
  const data = { name: '</script><script>alert(1)</script>' };
  const html = jsonLdHtml(data);
  assert.ok(!html.includes('<'), html);
  assert.deepEqual(JSON.parse(html), data);
});

test('every page writes structured data through the helper', () => {
  for (const file of readdirSync('app', {
    recursive: true,
    encoding: 'utf8',
  })) {
    if (!file.endsWith('.tsx')) continue;
    const page = readFileSync(`app/${file}`, 'utf8');
    if (!page.includes('application/ld+json')) continue;
    assert.ok(page.includes('jsonLdHtml('), file);
    assert.ok(!page.includes('JSON.stringify('), file);
  }
});
