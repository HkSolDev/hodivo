import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAdDraft } from '../src/lib/ad-draft.js';

const draft = {
  format: 'text',
  headline: ' Practice test ',
  destinationUrl: 'https://example.com/practice',
  description: '',
  businessName: '',
  sizes: ['tall'],
  artwork: {},
};

test('validates and normalizes a text ad', () => {
  assert.deepEqual(parseAdDraft(draft), {
    ...draft,
    headline: 'Practice test',
  });
});

test('rejects invalid destinations, sizes, and mismatched artwork', () => {
  for (const change of [
    { destinationUrl: 'http://example.com' },
    { destinationUrl: 'https://person:secret@example.com' },
    { sizes: [] },
    { sizes: ['tall', 'tall'] },
    { sizes: ['other'] },
    { format: 'image' },
    { artwork: { tall: 'arbitrary data' } },
    { format: 'image', artwork: { tall: 'data:image/jpeg;base64,PHN2Zz4=' } },
    { authUserId: 'another-account' },
  ]) {
    assert.equal(parseAdDraft({ ...draft, ...change }), null);
  }
});
