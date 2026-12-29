import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateMetadata } from '../app/jobs/hub/[slug]/page';
import { generateSitemap } from '../app/sitemap';

const noindex = { index: false, follow: true };
const job = {
  id: 'one',
  postName: 'Energy Analyst',
  educationRequired: 'Degree; Assam candidates may apply',
  applicationLastDate: '2099-01-01',
};

// Like the API: the keyword alone finds the job, the state filter does not.
function jobsApi(url: URL) {
  const found = url.searchParams.has('state') ? [] : [job];
  return Response.json({
    data: found,
    pagination: { page: 1, totalPages: 1, totalItems: found.length },
  });
}

test('a hub the visitor sees as empty is noindex, unless the list failed', async (t) => {
  let down = false;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) =>
    down
      ? new Response(null, { status: 503 })
      : jobsApi(new URL(String(input))),
  );
  const robots = async (slug: string) =>
    (await generateMetadata({ params: Promise.resolve({ slug }) })).robots;

  assert.deepEqual(await robots('assam'), noindex);
  assert.notDeepEqual(await robots('police'), noindex);
  down = true;
  assert.notDeepEqual(await robots('telangana'), noindex);
});

test('the sitemap lists only the hubs that show a job', async () => {
  const empty: Record<string, unknown> = {
    '/api/papers': { hubs: [] },
    '/api/mock-tests': { exams: [] },
    '/api/exam-updates': { items: [], nextCursor: null },
    '/api/corporate/jobs': { data: [], pagination: { totalPages: 0 } },
    '/api/corporate/roles': { roles: [] },
    '/api/prep/government': { courses: [] },
  };
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/jobs') return jobsApi(url);
    const body = empty[url.pathname];
    return body ? Response.json(body) : new Response(null, { status: 404 });
  }) as typeof fetch;

  const paths = (
    await generateSitemap({ fetchImpl, backendUrl: 'http://api' })
  ).map((entry) => new URL(entry.url).pathname);

  assert.ok(paths.includes('/jobs/police'));
  assert.ok(!paths.includes('/jobs/assam'));
});
