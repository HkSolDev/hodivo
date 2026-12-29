// Only the open paper of each exam is listed in the sitemap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSitemap } from '../app/sitemap';
import { generateMetadata } from '../app/papers/[examKey]/[paperSlug]/page';

const paper = (slug: string, year: number) => ({
  slug,
  year,
  examKey: 'ssc',
  examName: 'SSC',
  stageOrPaper: 'Tier 1',
  title: slug,
});

test('sitemap lists the newest paper of an exam and not the gated ones', async () => {
  const bodies: Record<string, unknown> = {
    '/api/jobs': { data: [], pagination: { totalPages: 1, totalItems: 0 } },
    '/api/papers': { hubs: [{ examKey: 'ssc', paperCount: 2 }] },
    '/api/papers/ssc': { papers: [paper('older', 2020), paper('newer', 2024)] },
    '/api/mock-tests': { exams: [] },
    '/api/exam-updates': { items: [], nextCursor: null },
    '/api/corporate/jobs': { data: [], pagination: { totalPages: 0 } },
    '/api/corporate/roles': { roles: [] },
    '/api/prep/government': { courses: [] },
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

test('only the open paper page is indexable, and a failed list adds no noindex', async (t) => {
  let listStatus = 200;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;
    if (path === '/api/papers/ssc')
      return Response.json(
        { papers: [paper('older', 2020), paper('newer', 2024)] },
        { status: listStatus },
      );
    const slug = path.split('/').pop()!;
    return Response.json({ paper: paper(slug, 2020), jobs: [] });
  });
  const robots = async (paperSlug: string) =>
    (
      await generateMetadata({
        params: Promise.resolve({ examKey: 'ssc', paperSlug }),
      })
    ).robots;

  assert.notDeepEqual(await robots('newer'), { index: false, follow: true });
  assert.deepEqual(await robots('older'), { index: false, follow: true });
  listStatus = 503;
  assert.notDeepEqual(await robots('newer'), { index: false, follow: true });
});
