import assert from 'node:assert/strict';
import { test } from 'node:test';

import { limitsFor } from '../lib/prepare-file/limits';

const sizes = (files: number, pdf = false) =>
  limitsFor(files, pdf).presets.map(([kb]) => kb);

test('one photo gets the small form limits and starts at 50 KB', () => {
  assert.deepEqual(sizes(1), [20, 50, 100, 200]);
  assert.equal(limitsFor(1, false).suggested, 50);
  assert.deepEqual(sizes(0), [20, 50, 100, 200]);
});

test('several photos get larger limits and start at 500 KB', () => {
  assert.deepEqual(sizes(2), [100, 200, 500]);
  assert.equal(limitsFor(20, false).suggested, 500);
});

test('a PDF keeps every limit', () => {
  assert.deepEqual(sizes(1, true), [20, 50, 100, 200, 500]);
  assert.equal(limitsFor(1, true).suggested, 50);
});
