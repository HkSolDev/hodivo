import assert from 'node:assert/strict';
import test from 'node:test';
import * as artwork from '../src/lib/ad-artwork.js';

test('private draft and campaign artwork use separate object keys', () => {
  const id = 'd1b10dfe-242f-4370-b87a-4fe614fad106';
  assert.match(
    artwork.adArtworkPrefix('draft', 'owner', id),
    /^draft\/[a-f0-9]{64}\//,
  );
  assert.match(
    artwork.adArtworkPrefix('campaign', 'owner', id),
    /^campaign\/[a-f0-9]{64}\//,
  );
});

test('configured artwork is written privately, read back, and scoped during cleanup', async (t) => {
  const configuration = {
    AD_ARTWORK_R2_BUCKET: 'private-artwork',
    AD_ARTWORK_R2_ACCESS_KEY_ID: 'fake-id',
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: 'fake-secret',
    R2_ENDPOINT: 'https://r2.example.test',
    R2_BUCKET: 'public-papers',
  };
  for (const [key, value] of Object.entries(configuration)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  const objects = new Map<string, string>();
  let fail = false;
  t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, configuration.R2_ENDPOINT);
    assert.match(url.pathname, /^\/private-artwork(?:\/|$)/);
    const key = url.pathname.replace(/^\/private-artwork\/?/, '');
    if (fail) return new Response(null, { status: 503 });
    if (init.method === 'PUT') {
      objects.set(key, String(init.body));
      return new Response(null, { status: 200 });
    }
    if (init.method === 'DELETE') {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const prefix = url.searchParams.get('prefix');
    if (prefix !== null) {
      // One key a page; the token has characters that XML and URLs must escape.
      const keys = [...objects.keys()].filter((key) => key.startsWith(prefix));
      const token = url.searchParams.get('continuation-token');
      const page = token ? Number(token.split('&+/=')[1]) : 0;
      const more = page + 1 < keys.length;
      const next = more
        ? `<NextContinuationToken>page&amp;+/=${page + 1}</NextContinuationToken>`
        : '';
      const content = keys
        .slice(page, page + 1)
        .map(
          (objectKey) =>
            `<Contents><Key>${objectKey}</Key><LastModified>2026-12-01T10:00:00.000Z</LastModified></Contents>`,
        )
        .join('');
      return new Response(
        `<ListBucketResult>${content}<IsTruncated>${more}</IsTruncated>${next}</ListBucketResult>`,
      );
    }
    const object = objects.get(key);
    return object === undefined
      ? new Response(null, { status: 404 })
      : new Response(object);
  });

  const id = 'd1b10dfe-242f-4370-b87a-4fe614fad106';
  const revision = '1589a02e-ded9-4107-882a-d17b7f87c1d6';
  const image = '{"image":"illustrative"}';
  await artwork.writeAdArtwork('draft', 'owner', id, revision, image);
  assert.equal(await artwork.readAdDraftArtwork('owner', id, revision), image);
  await assert.rejects(
    artwork.readAdDraftArtwork('different-owner', id, revision),
  );
  await artwork.writeAdArtwork('campaign', 'owner', id, 'artwork.json', image);
  await artwork.writeAdArtwork('campaign', 'owner', id, revision, image);
  const modifiedAt = new Date('2026-12-01T10:00:00.000Z');
  assert.deepEqual(await artwork.listAdArtwork('campaign', 'owner', id), [
    { file: 'artwork.json', modifiedAt },
    { file: revision, modifiedAt },
  ]);
  await artwork.removeAdArtworkRevision('campaign', 'owner', id, revision);
  await artwork.removeAdArtworkRevision('draft', 'owner', id, revision);
  assert.deepEqual([...objects.values()], [image]);
  assert.match([...objects.keys()][0], /^campaign\//);
  fail = true;
  await assert.rejects(
    artwork.writeAdArtwork('draft', 'owner', id, revision, image),
  );
  await assert.rejects(artwork.readAdDraftArtwork('owner', id, revision));
});
