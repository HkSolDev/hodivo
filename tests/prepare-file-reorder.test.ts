import assert from 'node:assert/strict';
import { test } from 'node:test';

import { moveItem } from '../lib/prepare-file/reorder';

test('moves an item up or down without changing the original list', () => {
  const pages = ['a', 'b', 'c'];
  assert.deepEqual(moveItem(pages, 2, -1), ['a', 'c', 'b']);
  assert.deepEqual(moveItem(pages, 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(pages, ['a', 'b', 'c']);
});

test('returns the same list when the move leaves the list', () => {
  const pages = ['a', 'b'];
  assert.equal(moveItem(pages, 0, -1), pages);
  assert.equal(moveItem(pages, 1, 1), pages);
});
