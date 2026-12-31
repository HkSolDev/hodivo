import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addFiles } from '../lib/prepare-file/add-files';

const file = (name: string, type: string) => new File(['x'], name, { type });
const a = file('a.png', 'image/png');
const b = file('b.jpg', 'image/jpeg');
const pdf = file('c.pdf', 'application/pdf');

test('new photos go after the ones already chosen', () => {
  assert.deepEqual(addFiles([a], [b]), [a, b]);
  assert.deepEqual(addFiles([], [a]), [a]);
});

test('a PDF is never mixed with photos: the new choice replaces', () => {
  assert.deepEqual(addFiles([a], [pdf]), [pdf]);
  assert.deepEqual(addFiles([pdf], [a]), [a]);
});
