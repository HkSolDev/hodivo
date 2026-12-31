import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pickWorkers, runPool } from '../lib/prepare-file/pool';

test('half the cores, limited by memory and by phone or computer', () => {
  assert.equal(pickWorkers({ cores: 4, memory: 2, touch: true }), 1);
  assert.equal(pickWorkers({ cores: 8, memory: 4, touch: true }), 2);
  assert.equal(pickWorkers({ cores: 6, touch: true }), 2);
  assert.equal(pickWorkers({ cores: 10, memory: 8, touch: false }), 4);
  assert.equal(pickWorkers({ cores: 1, touch: false }), 1);
});

test('the pool keeps the input order and never exceeds its size', async () => {
  let running = 0;
  let most = 0;
  const result = await runPool([30, 5, 10, 1], 2, async (ms) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, ms));
    running--;
    return ms * 2;
  });
  assert.deepEqual(result, [60, 10, 20, 2]);
  assert.equal(most, 2);
});
