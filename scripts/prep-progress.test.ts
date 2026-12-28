import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  firstUnfinished,
  importBatches,
  withUnsaved,
} from '../lib/prep/progress.js';

test('get started points at the first topic not marked done', () => {
  const topics = ['a', 'b', 'c'];
  assert.equal(firstUnfinished(topics, []), 'a');
  // Topics may be finished out of order.
  assert.equal(firstUnfinished(topics, ['a', 'c']), 'b');
  assert.equal(firstUnfinished(topics, topics), null);
  assert.equal(firstUnfinished([], []), null);
});

test('unsaved taps win over what the account last returned', () => {
  const saved = ['c:a', 'c:b'];
  const unsaved = new Map([
    ['c:a', false],
    ['c:z', true],
  ]);
  assert.deepEqual(withUnsaved(saved, unsaved), ['c:b', 'c:z']);
});

test('ticks are imported in batches the server accepts', () => {
  const keys = Array.from({ length: 501 }, (_, i) => `role:stage-${i}`);
  const batches = importBatches([...keys, 'broken']);
  assert.deepEqual(
    batches.map((batch) => batch.length),
    [500, 1],
  );
  assert.deepEqual(batches[0]![0], { courseId: 'role', itemId: 'stage-0' });
});
