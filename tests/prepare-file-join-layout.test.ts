import assert from 'node:assert/strict';
import { test } from 'node:test';

import { joinLayout, looksLikeCards } from '../lib/prepare-file/join-layout';

const wide = { width: 800, height: 500 };
const tall = { width: 500, height: 800 };

test('wide photos go top and bottom, tall ones side by side', () => {
  const stacked = joinLayout([wide, wide]);
  assert.equal(stacked.layout, 'stack');
  assert.deepEqual([stacked.width, stacked.height], [800, 1024]);
  assert.deepEqual(stacked.places[1], {
    x: 0,
    y: 524,
    width: 800,
    height: 500,
  });
  const row = joinLayout([tall, tall]);
  assert.equal(row.layout, 'row');
  assert.deepEqual([row.width, row.height], [1024, 800]);
});

test('card size places each side at 85.6 x 54 mm on an A4 page', () => {
  const page = joinLayout([wide, wide], 'card');
  assert.deepEqual([page.width, page.height], [2480, 3508]);
  // 85.6 mm at 300 dots per inch is 1011 dots; the photo keeps its shape.
  assert.equal(page.places[0].width, 1011);
  assert.equal(page.places[0].x, Math.round((2480 - 1011) / 2));
  assert.ok(page.places[1].y > page.places[0].y + page.places[0].height);
});

test('a fourth photo drops ID card size instead of cutting photos off', () => {
  assert.equal(joinLayout(Array(4).fill(wide), 'card').layout, 'stack');
});

test('the joined picture stays small enough for a phone to draw', () => {
  const huge = { width: 4000, height: 3000 };
  const { width, height } = joinLayout(Array(12).fill(huge), 'stack');
  assert.ok(Math.max(width, height) <= 4096);
});

test('two card-shaped photos are recognised', () => {
  assert.ok(looksLikeCards([wide, tall]));
  assert.ok(!looksLikeCards([wide, { width: 800, height: 800 }]));
  assert.ok(!looksLikeCards([wide]));
});
