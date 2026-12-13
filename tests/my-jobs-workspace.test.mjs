import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chromium, expect } from 'playwright/test';

const require = createRequire(import.meta.url);
const { build } = require(
  require.resolve('esbuild', { paths: [require.resolve('tsx')] }),
);

test('My Jobs workspace: delayed session, staggered columns, no-flash Saved->Applied move, desktop & mobile', async (t) => {
  const result = await build({
    entryPoints: ['tests/fixtures/my-jobs-workspace.tsx'],
    bundle: true,
    write: false,
    platform: 'browser',
    jsx: 'automatic',
    tsconfig: 'tsconfig.next.json',
    plugins: [
      {
        name: 'browser-test-boundaries',
        setup(b) {
          b.onResolve({ filter: /^next\/navigation$/ }, () => ({
            path: 'navigation',
            namespace: 'navigation-fixture',
          }));
          b.onLoad({ filter: /.*/, namespace: 'navigation-fixture' }, () => ({
            contents:
              'export function usePathname() { return window.location.pathname }',
          }));
          b.onResolve({ filter: /^next\/link$/ }, () => ({
            path: 'link',
            namespace: 'fixture',
          }));
          b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
            contents:
              'import React from "react"; export default function Link({children,...props}) { return React.createElement("a",props,children) }',
            resolveDir: process.cwd(),
          }));
          b.onLoad({ filter: /\.css$/ }, () => ({
            contents: 'export default {}',
            loader: 'js',
          }));
        },
      },
    ],
    define: { 'process.env.NODE_ENV': '"development"' },
  });

  const server = createServer((req, res) => {
    if (req.url === '/bundle.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(result.outputFiles[0].text);
    } else {
      res.setHeader('Content-Type', 'text/html');
      res.end('<div id="root"></div><script src="/bundle.js"></script>');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  const address = server.address();
  assert(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;

  const browser = await chromium.launch({
    executablePath: existsSync(chromium.executablePath())
      ? chromium.executablePath()
      : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  t.after(() => browser.close());

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();

  let releaseSession;
  let releaseSaved;
  let releaseApplied;
  const sessionGate = new Promise((r) => {
    releaseSession = r;
  });
  const savedGate = new Promise((r) => {
    releaseSaved = r;
  });
  const appliedGate = new Promise((r) => {
    releaseApplied = r;
  });
  let movedToApplied = false;

  const job1 = {
    id: 'job-1',
    slug: 'ssc-cgl-2026-test',
    postName: 'SSC CGL Inspector',
    organization: 'Staff Selection Commission',
    vacancies: 500,
    applicationLastDate: '2026-12-21',
    educationRequired: 'Bachelor degree',
    source: { name: 'SSC' },
  };

  await page.route('**/api/auth/get-session', async (route) => {
    await sessionGate;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: 'u1', name: 'Test User' },
        needsRefresh: false,
      }),
    });
  });

  await page.route('**/api/saved-jobs?page=*', async (route) => {
    await savedGate;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: movedToApplied
          ? []
          : [{ ...job1, savedAt: '2026-12-10T08:00:00.000Z' }],
        pagination: {
          page: 1,
          pageSize: 20,
          totalItems: movedToApplied ? 0 : 1,
          totalPages: movedToApplied ? 0 : 1,
        },
      }),
    });
  });

  await page.route('**/api/applied-jobs?page=*', async (route) => {
    await appliedGate;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: movedToApplied
          ? [{ ...job1, appliedAt: '2026-12-13T08:00:00.000Z' }]
          : [],
        pagination: {
          page: 1,
          pageSize: 20,
          totalItems: movedToApplied ? 1 : 0,
          totalPages: movedToApplied ? 1 : 0,
        },
      }),
    });
  });

  await page.route('**/api/applied-jobs/job-1', async (route) => {
    movedToApplied = true;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        applied: true,
        appliedAt: '2026-12-13T08:00:00.000Z',
      }),
    });
  });

  await page.goto(`${origin}/profile`);

  // Both skeletons appear immediately while session is delayed.
  await expect(
    page.getByRole('status', { name: 'Loading your saved jobs…' }),
  ).toBeVisible();
  await expect(
    page.getByRole('status', { name: 'Loading your applied jobs…' }),
  ).toBeVisible();

  // Release session -> skeletons stay until each column's own fetch resolves.
  releaseSession();
  releaseSaved();

  // Saved renders while Applied is still loading its skeleton.
  await expect(page.getByText('SSC CGL Inspector')).toBeVisible();
  await expect(page.getByText('Apply by 21 Dec')).toBeVisible();
  await expect(
    page.getByRole('status', { name: 'Loading your applied jobs…' }),
  ).toBeVisible();

  // Release Applied -> empty state renders.
  releaseApplied();
  await expect(
    page.getByRole('heading', { name: 'No applied jobs yet' }),
  ).toBeVisible();

  // Move Saved -> Applied without flashing skeletons.
  await page.getByRole('button', { name: 'Mark as applied' }).click();
  await expect(
    page.getByRole('status', { name: 'Loading your saved jobs…' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('status', { name: 'Loading your applied jobs…' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Your shortlist starts here' }),
  ).toBeVisible();
  await expect(page.getByText('Applied on 13 Dec')).toBeVisible();

  // Mobile segmented control check.
  await page.setViewportSize({ width: 390, height: 844 });
  const savedTab = page.getByRole('tab', { name: /Saved/ });
  const appliedTab = page.getByRole('tab', { name: /Applied/ });
  await expect(savedTab).toHaveAttribute('aria-selected', 'true');
  await appliedTab.click();
  await expect(appliedTab).toHaveAttribute('aria-selected', 'true');

  await context.close();
});
