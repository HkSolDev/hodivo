import assert from 'node:assert/strict';
import { test } from 'node:test';

import { goodConnection } from '../lib/prepare-file/ml-model';

test('the larger model is only fetched when the connection can take it', () => {
  // Safari and Firefox say nothing about the connection.
  assert.equal(goodConnection(undefined), true);
  assert.equal(goodConnection({ effectiveType: '4g', downlink: 10 }), true);
  assert.equal(goodConnection({ effectiveType: '3g', downlink: 10 }), false);
  assert.equal(goodConnection({ effectiveType: '4g', downlink: 0.8 }), false);
  assert.equal(goodConnection({ effectiveType: '4g', saveData: true }), false);
});
