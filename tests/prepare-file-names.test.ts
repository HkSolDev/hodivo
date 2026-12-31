import assert from 'node:assert/strict';
import { test } from 'node:test';

import { downloadName, uniqueNames } from '../lib/prepare-file/names';

test('a download name starts with hodivo and keeps the photo’s own name', () => {
  assert.equal(
    downloadName('My Photo.PNG', 200, 'jpg'),
    'HODIVO_My Photo_200kb.jpg',
  );
  assert.equal(downloadName('.png', 50, 'pdf'), 'HODIVO_file_50kb.pdf');
});

test('two photos with one name do not overwrite each other in a zip', () => {
  assert.deepEqual(uniqueNames(['a.jpg', 'a.jpg', 'b.jpg', 'a.jpg']), [
    'a.jpg',
    'a (2).jpg',
    'b.jpg',
    'a (3).jpg',
  ]);
});
