import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { proxy } from '../proxy.js';

test('proxy rewrites known job hub slugs to /jobs/hub/[slug] with query params and passes job detail slugs through', () => {
  const hubReq = new NextRequest(
    'https://hodivo.app/jobs/graduate?page=2&sort=soonest',
    { headers: { accept: 'text/html' } },
  );
  const hubRes = proxy(hubReq);
  assert.equal(
    hubRes.headers.get('x-middleware-rewrite'),
    'https://hodivo.app/jobs/hub/graduate?page=2&sort=soonest',
  );
  assert.equal(hubRes.headers.get('vary'), 'Accept');

  const jobReq = new NextRequest(
    'https://hodivo.app/jobs/ssc-cgl-2026-abc123?ref=home',
    { headers: { accept: 'text/html' } },
  );
  const jobRes = proxy(jobReq);
  assert.equal(jobRes.headers.get('x-middleware-rewrite'), null);
  assert.equal(jobRes.headers.get('vary'), 'Accept');
});
