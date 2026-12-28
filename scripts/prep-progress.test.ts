import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstUnfinished } from '../lib/prep/progress.js';

test('get started points at the first topic not marked done', () => {
  const topics = ['a', 'b', 'c'];
  assert.equal(firstUnfinished(topics, []), 'a');
  // Topics may be finished out of order.
  assert.equal(firstUnfinished(topics, ['a', 'c']), 'b');
  assert.equal(firstUnfinished(topics, topics), null);
  assert.equal(firstUnfinished([], []), null);
});
