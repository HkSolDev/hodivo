// AdSense reads these from the live site. A missing one costs the approval.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ADSENSE_PUBLISHER_ID } from '../components/ads/adsense';

const read = (path: string) => readFileSync(path, 'utf8');

test('ads.txt names our publisher and ships in the live image', () => {
  const id = ADSENSE_PUBLISHER_ID.replace('ca-', '');
  assert.equal(
    read('public/ads.txt').trim(),
    `google.com, ${id}, DIRECT, f08c47fec0942fa0`,
  );
  assert.match(
    read('deployment/frontend.Dockerfile'),
    /COPY public\/ads\.txt /,
  );
});

test('every page carries the AdSense code', () => {
  assert.match(read('app/layout.tsx'), /<AdSenseScript \/>/);
  assert.match(read('app/layout.tsx'), /'google-adsense-account'/);
});
