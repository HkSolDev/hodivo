import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { chromium, expect } from 'playwright/test';
import {
  externalReferrer,
  isMeasuredPath,
} from '../components/analytics/analytics-page';

const LIVE = 'https://hodivo.app';
const PORT = 18893;

test('analytics skips private pages and trims referrers', () => {
  for (const path of ['/', '/jobs/graduate', '/advertise', '/authority'])
    assert.equal(isMeasuredPath(path), true, path);
  for (const path of ['/profile', '/profile/mock-test-history', '/admin/ads'])
    assert.equal(isMeasuredPath(path), false, path);

  assert.equal(
    externalReferrer('https://www.google.com/search?q=private', LIVE),
    'https://www.google.com/',
  );
  assert.equal(externalReferrer(`${LIVE}/jobs?q=private`, LIVE), '');
  assert.equal(externalReferrer('', LIVE), '');
});

test('Google Analytics loads only after consent and stops on withdrawal', async (t) => {
  const api = createServer((_request, response) => {
    response.statusCode = 401;
    response.setHeader('Content-Type', 'application/json');
    response.end('{"error":"Please sign in again."}');
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => new Promise<void>((resolve) => api.close(() => resolve())));
  const address = api.address();
  assert(address && typeof address !== 'string');

  const next = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)],
    {
      env: {
        ...process.env,
        BACKEND_INTERNAL_URL: `http://127.0.0.1:${address.port}`,
      },
      stdio: 'ignore',
    },
  );
  t.after(() => {
    next.kill();
  });
  const local = `http://127.0.0.1:${PORT}`;
  let ready = false;
  for (let attempt = 0; attempt < 100 && !ready; attempt++) {
    ready = await fetch(`${local}/privacy`, {
      signal: AbortSignal.timeout(1000),
    }).then(
      (response) => response.ok,
      () => false,
    );
    if (!ready) await setTimeout(100);
  }
  assert(ready, 'Built Next.js test server must start');

  const browser = await chromium
    .launch()
    .catch(() => chromium.launch({ channel: 'chrome' }));
  t.after(() => browser.close());
  const context = await browser.newContext();
  const googleRequests: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === local) return route.continue();
    if (url.origin === LIVE) {
      const response = await route.fetch({
        url: `${local}${url.pathname}${url.search}`,
      });
      return route.fulfill({ response });
    }
    if (url.hostname === 'www.googletagmanager.com')
      googleRequests.push(url.href);
    return route.abort();
  });

  const page = await context.newPage();
  const pageViews = () =>
    page.evaluate(() =>
      ((window as Window & { dataLayer?: IArguments[] }).dataLayer ?? [])
        .map((entry) => Array.from(entry))
        .filter(
          ([command, name]) => command === 'event' && name === 'page_view',
        )
        .map(([, , params]) => params as Record<string, string>),
    );
  const isDisabled = () =>
    page.evaluate(
      () =>
        (window as unknown as Record<string, unknown>)[
          'ga-disable-G-SFDY7VYEZM'
        ],
    );
  const notice = page.getByRole('region', { name: 'Analytics cookies' });

  await page.goto(`${local}/terms`);
  await page.waitForLoadState('networkidle');
  await expect(notice).toHaveCount(0);

  await page.goto(`${LIVE}/terms?q=private-search&attemptId=private-id`);
  await expect(notice).toBeVisible();
  assert.equal(googleRequests.length, 0, 'nothing loads before a choice');

  await notice.getByRole('button', { name: 'Accept' }).click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => googleRequests.length).toBe(1);
  const queued = await page.evaluate(() =>
    JSON.stringify(
      (window as Window & { dataLayer?: IArguments[] }).dataLayer?.map(
        (entry) => Array.from(entry),
      ),
    ),
  );
  assert.doesNotMatch(queued, /private-/);
  // Google's script ignores these options when they are passed to `config`.
  assert.match(
    queued,
    /\["set",\{"send_page_view":false,"allow_google_signals":false,"allow_ad_personalization_signals":false/,
  );

  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'Privacy', exact: true })
    .click();
  await expect(page).toHaveURL(`${LIVE}/privacy`);
  await expect.poll(async () => (await pageViews()).length).toBe(2);
  assert.deepEqual(
    (await pageViews()).map((view) => view.page_location),
    [`${LIVE}/terms`, `${LIVE}/privacy`],
  );

  await context.addCookies([
    { name: '_ga', value: 'test', domain: '.hodivo.app', path: '/' },
    { name: '_ga_TEST', value: 'test', domain: '.hodivo.app', path: '/' },
    { name: 'unrelated', value: 'keep', domain: '.hodivo.app', path: '/' },
  ]);
  await page.getByRole('button', { name: 'Decline' }).click();
  await expect(
    page.getByText('Google Analytics is off in this browser.'),
  ).toBeVisible();
  assert.equal(await isDisabled(), true);
  assert.deepEqual(
    (await context.cookies(LIVE)).map((cookie) => cookie.name),
    ['unrelated'],
  );

  await page.reload();
  await expect(
    page.getByText('Google Analytics is off in this browser.'),
  ).toBeVisible();
  await expect(notice).toHaveCount(0);
  assert.equal(googleRequests.length, 1, 'a declined visit loads nothing');

  await page.getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => googleRequests.length).toBe(2);
  await page.goto(`${LIVE}/sign-in`);
  await page.waitForLoadState('networkidle');
  assert.equal(await isDisabled(), true);
  assert.equal(googleRequests.length, 2, 'private pages are not measured');
});
