import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fetchSession } from '../lib/auth/server-session';

async function sentHeaders(incoming: Record<string, string>) {
  let sent = new Headers();
  await fetchSession(new Headers(incoming), {
    backendUrl: 'http://api',
    fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
      sent = new Headers(init?.headers);
      return Response.json(null);
    }) as typeof fetch,
  });
  return sent;
}

test('the sign-in check tells the API which visitor it is for', async () => {
  const sent = await sentHeaders({
    cookie: 's=1',
    'cf-connecting-ip': '203.0.113.9',
    authorization: 'Bearer not-ours-to-forward',
  });
  assert.equal(sent.get('cookie'), 's=1');
  assert.equal(sent.get('cf-connecting-ip'), '203.0.113.9');
  assert.equal(sent.get('authorization'), null);
  assert.equal(
    (await sentHeaders({ cookie: 's=1' })).has('cf-connecting-ip'),
    false,
  );
});

// A page with its own fetch would put every visitor back in one allowance.
test('server code asks who is signed in only through fetchSession', () => {
  for (const [file, call] of [
    ['app/profile/page.tsx', 'hasSession'],
    ['app/mock-tests/[examKey]/[setSlug]/page.tsx', 'hasSession'],
    ['lib/advertise/session-email.ts', 'fetchSession('],
    ['components/papers/paper-access.ts', 'fetchSession('],
  ] as const) {
    const source = readFileSync(file, 'utf8');
    assert.ok(source.includes(call), file);
    assert.ok(!source.includes('}/api/auth/get-session'), file);
  }
});
