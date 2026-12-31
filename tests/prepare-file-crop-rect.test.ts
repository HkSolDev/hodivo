import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  boundsOf,
  dragRect,
  FULL,
  toPixels,
} from '../lib/prepare-file/crop-rect';

test('corners move alone, stay inside the photo and keep a minimum size', () => {
  assert.deepEqual(dragRect(FULL, 'se', -0.5, -0.25), {
    left: 0,
    top: 0,
    right: 0.5,
    bottom: 0.75,
  });
  assert.equal(dragRect(FULL, 'nw', -1, -1).left, 0);
  assert.equal(dragRect(FULL, 'nw', 2, 0).left, 0.95);
  assert.equal(dragRect(FULL, 'se', -2, 0).right, 0.05);
});

test('moving the whole box keeps its size and stays inside', () => {
  const box = { left: 0.25, top: 0.25, right: 0.75, bottom: 0.5 };
  assert.deepEqual(dragRect(box, 'move', 1, -1), {
    left: 0.5,
    top: 0,
    right: 1,
    bottom: 0.25,
  });
});

test('screen fractions become whole pixels of the full photo', () => {
  assert.deepEqual(
    toPixels({ left: 0.1, top: 0, right: 0.6, bottom: 1 }, 4000, 3000),
    { x: 400, y: 0, width: 2000, height: 3000 },
  );
});

test('four found corners become the box around them, or nothing', () => {
  const corners = [
    { x: 100, y: 220 },
    { x: 900, y: 200 },
    { x: 920, y: 1800 },
    { x: 80, y: 1780 },
  ];
  assert.deepEqual(boundsOf(corners, 1000, 2000), {
    left: 0.08,
    top: 0.1,
    right: 0.92,
    bottom: 0.9,
  });
  // A speck is a wrong guess, and the whole photo leaves nothing to cut.
  const speck = corners.map(({ x, y }) => ({ x: x / 10, y: y / 10 }));
  assert.equal(boundsOf(speck, 1000, 2000), null);
  const whole = [
    { x: 2, y: 2 },
    { x: 998, y: 0 },
    { x: 1000, y: 2000 },
    { x: 0, y: 1996 },
  ];
  assert.equal(boundsOf(whole, 1000, 2000), null);
});
