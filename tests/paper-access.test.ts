// Sign-in and rate limit on paper PDFs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GET } from '../app/api/papers/official-pdf/route';
import { withSignedPaperReaderUrls } from '../components/papers/paper-pdf-proxy';

const stored = 'https://files.hodivo.app/papers/ssc/one.pdf';
const external = 'https://cdn.example.com/one.pdf';
const paper = {
  id: 'p',
  examKey: 'ssc',
  slug: 'one',
  examName: 'SSC',
  title: 'One',
  year: 2024,
  questionPaperR2Url: stored,
  answerKeyStatus: 'NONE' as const,
};
const link = (open: boolean) =>
  withSignedPaperReaderUrls({ ...paper, questionPaperR2Url: external }, open)
    .questionPaperReaderUrl!;
const get = (path: string, headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost${path}`, { headers }));

test('a sign-in page carries no file address of its own', () => {
  const gated = withSignedPaperReaderUrls(paper, false);
  assert.equal(gated.questionPaperR2Url, null);
  assert.match(gated.questionPaperReaderUrl!, /^\/api\/papers\/official-pdf\?/);
});

test('sign-in is required except for the open paper', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async (input: string, init?: RequestInit) =>
      String(input).endsWith('/get-session')
        ? Response.json(
            new Headers(init?.headers).get('cookie') === 's=good'
              ? { user: { id: 'u' } }
              : null,
          )
        : new Response('%PDF-1.7', {
            headers: { 'content-type': 'application/pdf' },
          }),
  );
  assert.equal((await get(link(false))).status, 401);
  assert.equal((await get(link(false), { cookie: 's=bad' })).status, 401);
  // A sign-in link cannot be edited into an open one.
  assert.equal((await get(`${link(false)}&open=1`)).status, 400);
  const signedIn = await get(link(false), { cookie: 's=good' });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.headers.get('cache-control'), 'private, no-store');
  assert.equal((await get(link(true))).status, 200);
  assert.equal(
    (await get(link(true), { 'sec-fetch-dest': 'document' })).status,
    403,
  );
});

test('one visitor is limited, and ranges have their own allowance', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response('%PDF-1.7', {
        headers: { 'content-type': 'application/pdf' },
      }),
  );
  const visitor = { 'cf-connecting-ip': '203.0.113.9' };
  for (let i = 0; i < 30; i++)
    assert.equal((await get(link(true), visitor)).status, 200);
  assert.equal((await get(link(true), visitor)).status, 429);
  const range = { ...visitor, range: 'bytes=100-200' };
  assert.equal((await get(link(true), range)).status, 200);
  const other = { 'cf-connecting-ip': '203.0.113.10' };
  assert.equal((await get(link(true), other)).status, 200);
});

test('a stored paper is not streamed: a signed-in reader gets its address', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ user: { id: 'u' } }),
  );
  const open = withSignedPaperReaderUrls(paper, true);
  assert.equal(open.questionPaperR2Url, stored);
  const path = withSignedPaperReaderUrls(paper, false).questionPaperReaderUrl!;
  assert.equal((await get(path)).status, 401);
  const response = await get(path, { cookie: 's=stored' });
  assert.deepEqual(await response.json(), { url: stored });
  // Only the sign-in check left the server, never the file.
  assert.equal(upstream.mock.callCount(), 1);
});

test('a guest with a stale cookie is asked to sign in, not told of a fault', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 401 }),
  );
  assert.equal((await get(link(false), { cookie: 's=old' })).status, 401);
});

test('an address that cannot be signed stays out of a sign-in page', () => {
  const gated = withSignedPaperReaderUrls(
    { ...paper, questionPaperR2Url: 'http://files.example.com/a.pdf' },
    false,
  );
  assert.equal(gated.questionPaperR2Url, null);
});

test('a near-complete range counts as a whole file', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response('%PDF-1.7', {
        headers: { 'content-type': 'application/pdf' },
      }),
  );
  const headers = {
    'cf-connecting-ip': '203.0.113.50',
    range: 'bytes=1-',
  };
  for (let i = 0; i < 30; i++) await get(link(true), headers);
  assert.equal((await get(link(true), headers)).status, 429);
});
