// Only the open paper of each exam is listed in the sitemap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSitemap } from '../app/sitemap';

const paper = (slug: string, year: number) => ({
  slug,
  year,
  examKey: 'ssc',
  title: slug,
});

test('sitemap lists the newest paper of an exam and not the gated ones', async () => {
  const bodies: Record<string, unknown> = {
    '/api/jobs': { data: [], pagination: { totalPages: 1 } },
    '/api/papers': { hubs: [{ examKey: 'ssc', paperCount: 2 }] },
    '/api/papers/ssc': { papers: [paper('older', 2020), paper('newer', 2024)] },
  };
  const fetchImpl = (async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;
    const body = bodies[path];
    return body ? Response.json(body) : new Response(null, { status: 404 });
  }) as typeof fetch;

  const paths = (
    await generateSitemap({ fetchImpl, backendUrl: 'http://api' })
  ).map((entry) => new URL(entry.url).pathname);

  assert.ok(paths.includes('/papers/ssc'));
  assert.ok(paths.includes('/papers/ssc/newer'));
  assert.ok(!paths.includes('/papers/ssc/older'));
});
