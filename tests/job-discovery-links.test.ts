import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tsImport } from 'tsx/esm/api';

const load = (path: string) =>
  tsImport(path, {
    parentURL: import.meta.url,
    tsconfig: 'tsconfig.next.json',
  });
const { Footer }: typeof import('../components/layout/footer') = await load(
  '../components/layout/footer.tsx',
);
const { pageNumbers }: typeof import('../components/jobs/page-numbers') =
  await load('../components/jobs/page-numbers.tsx');
const { HubDirectory }: typeof import('../components/jobs/hub-directory') =
  await load('../components/jobs/hub-directory.tsx');
const { populatedHubs }: typeof import('../components/jobs/populated-hubs') =
  await load('../components/jobs/populated-hubs.ts');

test('the footer links corporate jobs and exam preparation', () => {
  const html = renderToStaticMarkup(createElement(Footer));
  for (const href of [
    '/corporate/jobs',
    '/corporate/prepare',
    '/prepare/government',
  ])
    assert.match(html, new RegExp(`href="${href}"`));
  assert.doesNotMatch(html, /<h[23]/);
});

test('page numbers keep the ends, the neighbours and every tenth page', () => {
  assert.deepEqual(pageNumbers(1, 65), [1, 2, 3, 10, 20, 30, 40, 50, 60, 65]);
  assert.deepEqual(
    pageNumbers(44, 65),
    [1, 10, 20, 30, 40, 42, 43, 44, 45, 46, 50, 60, 65],
  );
  assert.deepEqual(pageNumbers(1, 2), [1, 2]);
  // Long lists widen the step so the row stays short.
  assert.ok(pageNumbers(1, 1000).length <= 15);
});

test('the directory links every hub with jobs and leaves empty ones out', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const q = new URL(String(input)).searchParams.get('q');
    if (q === 'Police') return new Response(null, { status: 503 });
    return Response.json({
      pagination: { totalItems: q === 'Assam' ? 0 : 1 },
    });
  });

  const html = renderToStaticMarkup(await HubDirectory());

  assert.match(html, /href="\/jobs\/latest"/);
  assert.match(html, /href="\/jobs\/telangana"/);
  assert.doesNotMatch(html, /href="\/jobs\/assam"/);
  // A count that failed says nothing about the hub, so its link stays.
  assert.match(html, /href="\/jobs\/police"/);
});

test('the sitemap fails on a hub count it cannot read', async () => {
  const down = (async () =>
    new Response(null, { status: 503 })) as unknown as typeof fetch;
  await assert.rejects(populatedHubs('http://api', { fetchImpl: down }), /503/);
});
