import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { chromium, expect } from 'playwright/test';

test('Next.js keyboard skip, detail navigation and Back preserve the public list', async (t) => {
  let profileSessionStatus = 401;
  const job = {
    id: 'navigation-fixture',
    postName: 'Example Technical Assistant',
    educationRequired: 'Diploma',
    applicationLastDate: null,
    vacancies: 10,
    payLevel: 'Level 6',
    source: { name: 'Example source' },
  };
  const archiveJobs = Array.from({ length: 29 }, (_, index) => ({
    ...job,
    id: `archive-id-${index}`,
    slug: `archive-job-${index}`,
    postName: `Archive example ${index}`,
  }));
  let archiveFixture = false;
  let failThirdPage = false;
  const archiveRequests: number[] = [];
  const api = createServer((request, response) => {
    if (request.url === '/api/auth/get-session') {
      response.setHeader('Content-Type', 'application/json');
      const status = request.headers.cookie?.includes(
        'aptus-test-session=fictional-session',
      )
        ? profileSessionStatus
        : 401;
      response.statusCode = status;
      response.end(
        JSON.stringify(
          status === 200
            ? { user: { id: 'fictional-account', name: 'Example User' } }
            : { error: 'Please sign in again.' },
        ),
      );
      return;
    }
    const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
    const path = request.url?.split('?')[0];
    if (path === '/api/corporate/filters') {
      response.end(JSON.stringify({ fields: [], places: [], roles: [] }));
      return;
    }
    if (path === '/api/corporate/jobs') {
      const page = Number(params.get('page') ?? '1');
      const data = Array.from({ length: 6 }, (_, index) => {
        // Page 3 overlaps completely. Page 4 still has new jobs.
        const offset = 5 * (page - 1 - Number(page >= 3));
        const id = `${params.get('country')}-${offset + index}`;
        return {
          id,
          slug: id,
          title: `Engineer ${id}`,
          company: { name: 'Example' },
          places: [],
          salaryCurrency: null,
          publishedAt: '2026-12-07T00:00:00Z',
        };
      });
      response.end(
        JSON.stringify({
          data,
          pagination: { page, totalItems: 21, totalPages: 5 },
        }),
      );
      return;
    }
    if (path === '/api/papers') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ hubs: [] }));
      return;
    }
    if (
      archiveFixture &&
      path === '/api/jobs' &&
      params.get('sort') === 'newest' &&
      !params.has('q')
    ) {
      const page = Number(params.get('page') ?? '1');
      archiveRequests.push(page);
      response.setHeader('Content-Type', 'application/json');
      if (page === 3 && failThirdPage) {
        failThirdPage = false;
        response.writeHead(503).end('{}');
        return;
      }
      const data = archiveJobs.slice((page - 1) * 10, page * 10);
      if (page === 2) data[0] = archiveJobs[9];
      response.end(
        JSON.stringify({
          data,
          pagination: {
            page,
            pageSize: 10,
            totalItems: archiveJobs.length,
            totalPages: 3,
          },
        }),
      );
      return;
    }
    if (path?.startsWith('/api/jobs/archive-')) {
      const key = path.split('/').at(-1);
      const detail = archiveJobs.find(
        ({ id, slug }) => id === key || slug === key,
      );
      response.writeHead(detail ? 200 : 404, {
        'Content-Type': 'application/json',
      });
      response.end(JSON.stringify(detail ?? {}));
      return;
    }
    if (path === '/api/exam-updates') {
      const kindParam = params.get('kind');
      const kind = kindParam === 'ADMIT_CARDS' ? 'ADMIT_CARD' : 'RESULT';
      const items = Array.from({ length: 3 }, (_, index) => ({
        id: `${kind.toLowerCase()}-${index}`,
        slug: `example-${kind.toLowerCase().replace('_', '-')}-${index}`,
        kind,
        scope: 'RECRUITMENT_WIDE',
        stage: 'CBT',
        title: `Example ${kind === 'RESULT' ? 'result' : 'admit card'} ${index + 1}`,
        summary: 'Official update summary.',
        officialNoticeUrl: 'https://example.gov.in/notice.pdf',
        officialPublishedAt: '2026-12-07T00:00:00.000Z',
        verifiedAt: '2026-12-07T00:00:00.000Z',
        status: 'PUBLISHED',
        publishedAt: '2026-12-07T00:00:00.000Z',
        recruitment: {
          title: 'Example Recruitment',
          cycleLabel: '2026',
        },
      }));
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ items, nextCursor: 'next-1' }));
      return;
    }
    const matching =
      params.get('q') === 'Technical'
        ? Array.from({ length: 7 }, (_, index) => ({
            ...job,
            id: `navigation-fixture-${index}`,
            postName: `${job.postName} ${index + 1}`,
          }))
        : params.get('q') === 'no-such-job'
          ? []
          : [job];
    const currentPage = Number(params.get('page') ?? '1');
    response.setHeader('Content-Type', 'application/json');
    response.end(
      JSON.stringify(
        request.url?.startsWith('/api/jobs?')
          ? {
              data: matching.slice((currentPage - 1) * 6, currentPage * 6),
              pagination: {
                page: currentPage,
                pageSize: 6,
                totalItems: matching.length,
                totalPages: Math.ceil(matching.length / 6),
              },
            }
          : job,
      ),
    );
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => new Promise<void>((resolve) => api.close(() => resolve())));
  const address = api.address();
  assert(address && typeof address !== 'string');

  // test:web builds Next first; this server reads only the isolated fixture API.
  const next = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', '18880'],
    {
      env: {
        ...process.env,
        APTUS_JOBS_CACHE_SECONDS: '0',
        BACKEND_INTERNAL_URL: `http://127.0.0.1:${address.port}`,
      },
      stdio: 'ignore',
    },
  );
  t.after(() => {
    next.kill();
  });
  const origin = 'http://127.0.0.1:18880';
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      ready = (await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok;
      if (ready) break;
    } catch {
      /* Wait for the test server to listen. */
    }
    await setTimeout(100);
  }
  assert(ready, 'Built Next.js test server must start');
  const bundled = chromium.executablePath();
  const browser = await chromium.launch({
    executablePath:
      process.env.APTUS_TEST_BROWSER ??
      (existsSync(bundled)
        ? bundled
        : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  });
  t.after(() => browser.close());
  await t.test(
    'corporate jobs append three filtered pages then wait for a click',
    async () => {
      const page = await browser.newPage({
        viewport: { width: 390, height: 640 },
      });
      try {
        await page.goto(`${origin}/corporate/jobs?country=IN`);
        const cards = page.locator('.corp-job-card');
        const next = page.getByRole('link', { name: 'Next', exact: true });
        await expect(next).toHaveAttribute(
          'href',
          '/corporate/jobs?country=IN&page=2',
        );
        await next.scrollIntoViewIfNeeded();
        await expect(cards).toHaveCount(11);
        await next.scrollIntoViewIfNeeded();
        await expect(cards).toHaveCount(16);
        await expect(cards.last()).toContainText('Engineer IN-15');
        await next.scrollIntoViewIfNeeded();
        await page.getByRole('button', { name: 'Load more' }).click();
        await expect(cards).toHaveCount(21);
        await expect(
          page.getByRole('button', { name: 'No more jobs' }),
        ).toBeDisabled();
        await cards.last().getByRole('button', { name: /Hide/ }).click();
        await page.getByRole('button', { name: 'Undo' }).click();
        await expect(cards).toHaveCount(21);

        await page.addInitScript(() =>
          Reflect.deleteProperty(window, 'IntersectionObserver'),
        );
        await page.goto(`${origin}/corporate/jobs?country=US&page=4`);
        await page.getByRole('button', { name: 'Load more' }).click();
        await expect(cards).toHaveCount(11);
        await expect(cards.first()).toContainText('Engineer US-10');
      } finally {
        await page.close();
      }
    },
  );
  await t.test(
    'open archive appends once, retries, and retains crawl and footer access',
    async (archiveTest) => {
      archiveFixture = true;
      archiveTest.after(() => {
        archiveFixture = false;
      });
      const plain = await browser.newPage({ javaScriptEnabled: false });
      try {
        const direct = await plain.goto(`${origin}/jobs?page=2`);
        assert.equal(direct?.status(), 200);
        const html = await direct!.text();
        assert.match(
          html,
          /rel="canonical" href="https:\/\/hodivo\.app\/jobs\?page=2"/,
        );
        await expect(plain.locator('[data-job-card]')).toHaveCount(10);
        await expect(
          plain.getByRole('link', { name: /Next page/ }),
        ).toHaveAttribute('href', '/jobs?page=3');
        await expect(
          plain.getByRole('button', { name: 'Load more' }),
        ).toHaveCount(0);
        await plain.getByRole('link', { name: /Next page/ }).click();
        await expect(plain).toHaveURL(`${origin}/jobs?page=3`);
        await expect(plain.locator('[data-job-card]')).toHaveCount(9);
        await expect(plain.locator('link[rel="canonical"]')).toHaveAttribute(
          'href',
          'https://hodivo.app/jobs?page=3',
        );
        await plain.getByRole('link', { name: /Previous page/ }).click();
        await expect(plain).toHaveURL(`${origin}/jobs?page=2`);
        const detail = await plain
          .getByRole('link', { name: 'Archive example 11' })
          .getAttribute('href');
        assert.equal(detail, '/jobs/archive-job-11');
        const canonicalJob = await plain.goto(`${origin}${detail}`);
        assert.equal(canonicalJob?.status(), 200);
        await expect(plain.locator('link[rel="canonical"]')).toHaveAttribute(
          'href',
          'https://hodivo.app/jobs/archive-job-11',
        );
      } finally {
        await plain.close();
      }
      const oldId = await fetch(`${origin}/jobs/archive-id-0`, {
        redirect: 'manual',
      });
      assert.equal(oldId.status, 308);
      assert.equal(oldId.headers.get('location'), '/jobs/archive-job-0');
      const missing = await fetch(`${origin}/jobs/archive-missing`);
      assert.equal(missing.status, 404);
      assert.match(
        await missing.text(),
        /<meta name="robots" content="noindex/,
      );

      archiveRequests.length = 0;
      failThirdPage = true;
      const mobile = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      try {
        await mobile.goto(`${origin}/jobs`);
        await mobile
          .getByRole('link', { name: /Next page/ })
          .scrollIntoViewIfNeeded();
        await expect(mobile.locator('[data-job-card]')).toHaveCount(19);
        const load = mobile.getByRole('button', { name: 'Load more' });
        await load.scrollIntoViewIfNeeded();
        await expect(load).toBeEnabled();
        assert.equal(archiveRequests.filter((page) => page === 2).length, 1);
        assert.equal(archiveRequests.filter((page) => page === 3).length, 0);
        await load.focus();
        await mobile.keyboard.press('Enter');
        const retry = mobile.getByRole('button', {
          name: 'Retry loading more jobs',
        });
        await expect(retry).toBeFocused();
        await expect(mobile.locator('[data-job-card]')).toHaveCount(19);
        await mobile.keyboard.press('Enter');
        await expect(mobile.locator('[data-job-card]')).toHaveCount(28);
        assert.equal(archiveRequests.filter((page) => page === 3).length, 2);
        await expect(mobile).toHaveURL(`${origin}/jobs`);
        const done = mobile.getByRole('button', { name: 'No more jobs' });
        await expect(done).toBeFocused();
        await expect(done).toBeDisabled();
        for (let step = 0; step < 30; step++) {
          await mobile.keyboard.press('Tab');
          if (await mobile.locator('footer :focus').count()) break;
        }
        await expect(mobile.locator('footer :focus')).toBeVisible();
        const footerLink = mobile
          .locator('footer')
          .getByRole('link', { name: 'Advertise on Hodivo' });
        await footerLink.scrollIntoViewIfNeeded();
        const bounds = await footerLink.boundingBox();
        const navigation = await mobile
          .locator('.primary-navigation')
          .boundingBox();
        assert(
          bounds && navigation && bounds.y + bounds.height <= navigation.y,
        );
        const backToTop = mobile.getByRole('button', { name: 'Back to top' });
        await expect(backToTop).toBeVisible();
        await mobile.evaluate(() =>
          window.scrollBy({ top: -150, behavior: 'instant' }),
        );
        await expect(backToTop).toBeVisible();
        const arrowBounds = await backToTop.boundingBox();
        assert(
          arrowBounds && arrowBounds.y + arrowBounds.height < navigation.y,
        );
        await mobile.emulateMedia({ reducedMotion: 'reduce' });
        await backToTop.focus();
        await mobile.keyboard.press('Enter');
        await expect(
          mobile.getByRole('heading', { name: 'Open Government Jobs' }),
        ).toBeFocused();
        await expect.poll(() => mobile.evaluate(() => window.scrollY)).toBe(0);
        await expect(backToTop).toHaveCount(0);
        for (const path of ['/jobs/closed', '/jobs/latest']) {
          await mobile.goto(`${origin}${path}`);
          await mobile
            .getByRole('link', { name: /Next page/ })
            .scrollIntoViewIfNeeded();
          await expect(mobile.locator('[data-job-card]')).toHaveCount(10);
          await expect(
            mobile.getByRole('button', { name: 'Load more' }),
          ).toHaveCount(0);
        }
      } finally {
        await mobile.close();
      }
      const home = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      try {
        await home.goto(`${origin}/?page=1`);
        await expect(home.locator('[data-job-card]')).toHaveCount(10);
        await expect(home.getByText('Page 1 of 3')).toHaveCount(0);
        await home.locator('[data-job-card]').last().scrollIntoViewIfNeeded();
        await expect(home.locator('[data-job-card]')).toHaveCount(19);
        await home.locator('[data-job-card]').last().scrollIntoViewIfNeeded();
        await expect(home.locator('[data-job-card]')).toHaveCount(28);
        await home.locator('[data-job-card]').last().scrollIntoViewIfNeeded();
        await expect(home).toHaveURL(/page=3/);
        await expect(
          home.getByRole('button', { name: 'Load more' }),
        ).toHaveCount(0);
        await home.goto(`${origin}/?page=1`);
        await expect(
          home.getByRole('link', { name: 'Site links' }),
        ).toBeHidden();
        await home.setViewportSize({ width: 1440, height: 900 });
        const siteLinks = home.getByRole('link', { name: 'Site links' });
        await expect(
          siteLinks.locator('..').getByRole('heading', { name: 'All jobs' }),
        ).toBeVisible();
        await siteLinks.focus();
        await home.keyboard.press('Enter');
        await expect(home.locator('#site-footer')).toBeFocused();
        await expect(
          home.getByRole('button', { name: 'Load more' }),
        ).toBeVisible();
        await expect(home.locator('[data-job-card]')).toHaveCount(10);
      } finally {
        await home.close();
      }

      const noScriptHome = await browser.newPage({ javaScriptEnabled: false });
      try {
        await noScriptHome.goto(`${origin}/?page=2`);
        await expect(
          noScriptHome.locator('link[rel="canonical"]'),
        ).toHaveAttribute('href', 'https://hodivo.app/?page=2');
        await expect(noScriptHome.locator('[data-job-card]')).toHaveCount(10);
        await noScriptHome.getByText('Browse by page', { exact: true }).click();
        await expect(
          noScriptHome.getByRole('link', { name: /Previous page/ }),
        ).toHaveAttribute('href', /[?&]page=1(?:[&#]|$)/);
        await noScriptHome.getByRole('link', { name: /Next page/ }).click();
        await expect(noScriptHome).toHaveURL(/page=3/);
        await expect(noScriptHome.locator('[data-job-card]')).toHaveCount(9);
      } finally {
        await noScriptHome.close();
      }
    },
  );
  const page = await browser.newPage();
  const prefetchedPaths = new Set<string>();
  const fullyPrefetchedPaths = new Set<string>();
  page.on('response', (response) => {
    const headers = response.request().headers();
    if (response.ok() && headers.rsc === '1') {
      const path = new URL(response.url()).pathname;
      prefetchedPaths.add(path);
      if (!headers['next-router-prefetch']) fullyPrefetchedPaths.add(path);
    }
  });
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({ json: { user: null, enabled: false } }),
  );
  const homePrefetch = page.waitForResponse((response) => {
    const headers = response.request().headers();
    return (
      new URL(response.url()).pathname === '/' &&
      response.ok() &&
      headers.rsc === '1' &&
      !headers['next-router-prefetch']
    );
  });
  await page.goto(`${origin}/papers`);
  await homePrefetch;
  await page.goto(origin);
  await expect
    .poll(() =>
      ['/exam-updates', '/tools/prepare-file'].filter(
        (path) => !prefetchedPaths.has(path),
      ),
    )
    .toEqual([]);
  await page.getByRole('button', { name: 'Prepare menu' }).hover();
  await expect.poll(() => fullyPrefetchedPaths.has('/papers')).toBe(true);
  await page.getByRole('button', { name: 'Typing menu' }).hover();
  await expect.poll(() => prefetchedPaths.has('/typing')).toBe(true);
  await page.mouse.move(0, 0);
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveText('Skip to content');
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'All jobs' })).toBeFocused();
  await page
    .locator('[data-job-card]')
    .first()
    .click({
      position: { x: 8, y: 8 },
    });
  await expect(page.locator('.job-detail h1')).toHaveText(job.postName);
  await t.test(
    'job section tabs stay below the header on narrow screens',
    async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      for (const width of [390, 759, 760, 834]) {
        await page.setViewportSize({ width, height: 600 });
        const tabs = page.getByRole('navigation', {
          name: 'Job detail views',
        });
        await tabs.evaluate((element) => {
          window.scrollBy(0, element.getBoundingClientRect().top + 50);
        });
        await expect
          .poll(
            () =>
              tabs.evaluate((element) => {
                const headerBottom = document
                  .querySelector('.app-header')!
                  .getBoundingClientRect().bottom;
                return Math.abs(
                  element.getBoundingClientRect().top - headerBottom,
                );
              }),
            {
              message: `Section tabs should be below the header at ${width}px`,
            },
          )
          .toBeLessThanOrEqual(1);

        const qualification = tabs.getByRole('link', {
          name: 'Qualification',
          exact: true,
        });
        await qualification.click();
        await expect(qualification).toHaveAttribute('aria-current', 'true');
        await expect(page.locator('#qualification')).toBeVisible();
        await expect(page.locator('#eligibility')).toBeHidden();
        await expect
          .poll(() =>
            tabs.evaluate((element) => {
              const section = document.getElementById('qualification')!;
              return (
                section.getBoundingClientRect().top -
                element.getBoundingClientRect().bottom
              );
            }),
          )
          .toBeGreaterThanOrEqual(0);
        await tabs
          .getByRole('link', { name: 'All details', exact: true })
          .click();
        await expect(page.locator('#eligibility')).toBeVisible();
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.emulateMedia({ reducedMotion: null });
    },
  );
  await page.goBack();
  await expect(page.locator('[data-job-card]')).toHaveCount(1);
  await expect(page.locator('[data-job-title]')).toHaveText(job.postName);

  await t.test(
    'shared navigation follows the reference at mobile, tablet and desktop sizes',
    async () => {
      const navigation = page.getByRole('navigation', {
        name: 'Main navigation',
        exact: true,
      });
      for (const width of [390, 759, 760, 820, 834, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(origin);
        await expect(
          navigation.getByRole('link', { name: 'Profile', exact: true }),
        ).toHaveCount(0);
        await expect(
          navigation.getByRole('link', { name: 'Home', exact: true }),
        ).toHaveAttribute('aria-current', 'page');
        await expect(
          navigation.getByRole('button', { name: 'Prepare menu', exact: true }),
        ).toBeVisible();
        await expect(
          navigation.locator('a[href="/sign-in"], a[href="/profile"]'),
        ).toHaveCount(0);
        if (width < 760) {
          await expect(
            navigation.getByRole('button', {
              name: 'Prepare menu',
              exact: true,
            }),
          ).toBeVisible();
          await expect(
            navigation.getByRole('button', {
              name: 'Typing menu',
              exact: true,
            }),
          ).toBeVisible();
        }
        await expect(page.locator('.header-signin')).toHaveCount(1);
        const metrics = await navigation.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const scrollWidth = document.documentElement.scrollWidth;
          const overflowingElements =
            scrollWidth > innerWidth
              ? Array.from(document.body.querySelectorAll('*'))
                  .map((node) => ({
                    element: node.tagName.toLowerCase(),
                    id: node.id,
                    className: node.getAttribute('class'),
                    right: Math.ceil(node.getBoundingClientRect().right),
                  }))
                  .filter(({ right }) => right > innerWidth)
                  .sort((a, b) => b.right - a.right)
                  .slice(0, 8)
              : [];
          return {
            position: getComputedStyle(element).position,
            bottom: bounds.bottom,
            headerHeight: document
              .querySelector('header')
              ?.getBoundingClientRect().height,
            overflow: scrollWidth > innerWidth,
            scrollWidth,
            overflowingElements,
            targets: Array.from(element.querySelectorAll('a'), (link) => ({
              width: link.getBoundingClientRect().width,
              height: link.getBoundingClientRect().height,
            })),
          };
        });
        assert.equal(
          metrics.overflow,
          false,
          `Homepage overflows at ${width}px (document width ${metrics.scrollWidth}px). Right-edge elements: ${JSON.stringify(metrics.overflowingElements)}`,
        );
        if (width >= 760) {
          const utility = await page.locator('.header-utility').boundingBox();
          const header = await page.locator('.site-header').boundingBox();
          assert(utility && header);
          assert(
            utility.x + utility.width <= header.x + header.width,
            `Header actions extend past the header content at ${width}px`,
          );
          if (width >= 820) {
            await expect(
              navigation.getByRole('button', {
                name: 'Typing menu',
                exact: true,
              }),
            ).toBeVisible();
            await expect(
              navigation.getByRole('link', {
                name: 'Resize Files',
                exact: true,
              }),
            ).toBeVisible();
          }
        }
        const jumpNav = page.getByRole('navigation', {
          name: 'Jump to section',
          exact: true,
        });
        if (width < 900) {
          await expect(jumpNav).toBeVisible();
          for (const [label, href] of [
            ['Jobs', '#jobs'],
            ['Results', '#results'],
            ['Admit Cards', '#admit-cards'],
          ]) {
            await expect(
              jumpNav.getByRole('link', { name: label, exact: true }),
            ).toHaveAttribute('href', href);
          }
        } else {
          await expect(jumpNav).toBeHidden();
        }
        const [jobsBox, resultsBox, admitBox] = await Promise.all([
          page.locator('#jobs').boundingBox(),
          page.locator('#results').boundingBox(),
          page.locator('#admit-cards').boundingBox(),
        ]);
        assert(jobsBox && resultsBox && admitBox);
        if (width < 720) {
          assert.equal(jobsBox.x, resultsBox.x);
          assert.equal(resultsBox.x, admitBox.x);
          assert(jobsBox.y + jobsBox.height < resultsBox.y);
          assert(resultsBox.y + resultsBox.height < admitBox.y);
        } else if (width < 900) {
          assert(jobsBox.x + jobsBox.width < resultsBox.x);
          assert(Math.abs(jobsBox.y - resultsBox.y) < 1);
          assert(Math.abs(jobsBox.width - resultsBox.width) < 1);
          assert(admitBox.y > jobsBox.y + jobsBox.height);
          assert(admitBox.width > jobsBox.width * 1.8);
        } else {
          assert(jobsBox.x + jobsBox.width + 8 < resultsBox.x);
          assert(resultsBox.x + resultsBox.width + 8 < admitBox.x);
          assert(Math.abs(jobsBox.y - resultsBox.y) < 1);
          assert(Math.abs(resultsBox.y - admitBox.y) < 1);
          assert(Math.abs(jobsBox.width - resultsBox.width) < 1);
          assert(Math.abs(resultsBox.width - admitBox.width) < 1);
          assert.equal(jobsBox.height, resultsBox.height);
          assert.equal(resultsBox.height, admitBox.height);
        }
        const resultFeedColors = await page
          .locator('#results [data-overview-feed] > li')
          .evaluateAll((rows) =>
            rows
              .slice(0, 3)
              .map((row) => getComputedStyle(row).backgroundColor),
          );
        assert.equal(resultFeedColors.length, 3);
        assert.notEqual(resultFeedColors[0], resultFeedColors[1]);
        assert.equal(resultFeedColors[0], resultFeedColors[2]);
        await expect(
          page.locator('#results [data-overview-feed]').getByRole('button', {
            name: 'Load more',
          }),
        ).toContainText('Loading more notices...');
        const feedScrollStyles = await page
          .locator('[data-overview-feed]')
          .evaluateAll((feeds) =>
            feeds.map((feed) => {
              const style = getComputedStyle(feed);
              return {
                overflowY: style.overflowY,
                scrollbarWidth: style.scrollbarWidth,
                scrollbarGutter: style.scrollbarGutter,
              };
            }),
          );
        assert.equal(feedScrollStyles.length, 3);
        for (const feedStyle of feedScrollStyles) {
          assert.equal(feedStyle.overflowY, 'auto');
          assert.equal(feedStyle.scrollbarWidth, 'none');
          assert.notEqual(feedStyle.scrollbarGutter, 'stable');
        }
        const glossyState = await page.evaluate(() => {
          const appHeader = document.querySelector('.app-header');
          const sectionHeader = document.querySelector('#results > header');
          const feed = document.querySelector('#results [data-overview-feed]');
          const firstRow = document.querySelector(
            '#results [data-overview-feed] > li',
          );
          if (!appHeader || !sectionHeader || !feed || !firstRow) return null;
          const appHeaderStyle = getComputedStyle(appHeader, '::before');
          const sectionHeaderStyle = getComputedStyle(sectionHeader);
          return {
            appBackdrop:
              appHeaderStyle.backdropFilter ||
              appHeaderStyle.getPropertyValue('-webkit-backdrop-filter'),
            headerPosition: sectionHeaderStyle.position,
            headerBackdrop:
              sectionHeaderStyle.backdropFilter ||
              sectionHeaderStyle.getPropertyValue('-webkit-backdrop-filter'),
            headerRect: sectionHeader.getBoundingClientRect().toJSON(),
            feedRect: feed.getBoundingClientRect().toJSON(),
            firstRowRect: firstRow.getBoundingClientRect().toJSON(),
          };
        });
        assert(glossyState);
        assert.match(glossyState.appBackdrop, /blur\(/);
        assert.equal(glossyState.headerPosition, 'absolute');
        assert.match(glossyState.headerBackdrop, /blur\(/);
        assert(glossyState.feedRect.top <= glossyState.headerRect.top + 1);
        assert(
          glossyState.firstRowRect.top >= glossyState.headerRect.bottom - 1,
        );
        assert.equal(metrics.position === 'fixed', width < 760);
        assert.equal(metrics.headerHeight, width < 760 ? 68 : 76);
        if (width >= 760) {
          const typing = navigation.getByRole('button', {
            name: 'Typing menu',
            exact: true,
          });
          await typing.hover();
          await expect(navigation.getByLabel('Typing modes')).toBeVisible();
          await navigation.locator('a[href="/exam-updates"]').hover();
          await expect(navigation.getByLabel('Typing modes')).toHaveCount(0);
        }
        if (width < 760) {
          assert(metrics.bottom >= 880 && metrics.bottom <= 900);
          assert(
            metrics.targets.every(
              ({ width: targetWidth, height }) =>
                targetWidth >= 44 && height >= 54,
            ),
          );
        }
        await page.goto(`${origin}/?q=Technical`);
        const cardColors = await page
          .locator('[data-job-card]')
          .evaluateAll((cards) =>
            cards
              .slice(0, 3)
              .map((card) => getComputedStyle(card).backgroundColor),
          );
        assert.equal(cardColors.length, 3);
        assert.notEqual(cardColors[0], cardColors[1]);
        assert.equal(cardColors[0], cardColors[2]);
        await navigation.locator('a[href="/exam-updates"]').focus();
        assert.equal(
          await page
            .locator(':focus')
            .evaluate((element) => getComputedStyle(element).outlineStyle),
          'solid',
        );
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(`${origin}/exam-updates`);
        await expect(
          navigation.locator('a[href="/exam-updates"]'),
        ).toHaveAttribute('aria-current', 'page');
        if (width < 760) {
          await expect(
            navigation.getByRole('link', { name: 'Sign in', exact: true }),
          ).toHaveCount(0);
          await page
            .getByRole('banner')
            .getByRole('link', { name: 'Sign in', exact: true })
            .click();
          await expect(page).toHaveURL(`${origin}/sign-in`);
          await expect(
            page.getByRole('heading', { name: 'Sign in to Hodivo' }),
          ).toBeVisible();
        }
        await page.goto(`${origin}/profile`);
        await expect(page).toHaveURL(`${origin}/profile`);
        await expect(
          page.getByRole('heading', { name: 'Sign in to view your profile' }),
        ).toBeVisible();
        await expect(page.locator('#profile-fields')).toHaveCount(0);
        await navigation
          .getByRole('link', { name: 'Home', exact: true })
          .click();
        await expect(page.locator('[data-job-card]')).toHaveCount(1);
      }
      const plain = await browser.newContext({
        javaScriptEnabled: false,
        viewport: { width: 390, height: 900 },
      });
      try {
        const noJs = await plain.newPage();
        await noJs.goto(origin);
        await noJs
          .locator('.primary-navigation a[href="/exam-updates"]')
          .click();
        await expect(noJs).toHaveURL(`${origin}/exam-updates`);
        await expect(
          noJs.locator('.primary-navigation a[href="/exam-updates"]'),
        ).toHaveAttribute('aria-current', 'page');
        await noJs.locator('.primary-navigation a[href="/"]').click();
        await expect(noJs.locator('[data-job-card]')).toHaveCount(1);
        const footerLink = noJs.locator('footer').getByRole('link', {
          name: 'Advertise on Hodivo',
          exact: true,
        });
        await footerLink.scrollIntoViewIfNeeded();
        const footerBounds = await footerLink.boundingBox();
        const navBounds = await noJs
          .locator('.primary-navigation')
          .boundingBox();
        assert(
          footerBounds &&
            navBounds &&
            footerBounds.y + footerBounds.height <= navBounds.y,
        );
        await noJs.goto(`${origin}/profile`);
        await expect(
          noJs.getByRole('heading', { name: 'Sign in to view your profile' }),
        ).toBeVisible();
        await expect(noJs.locator('#profile-fields')).toHaveCount(0);
      } finally {
        await plain.close();
      }
    },
  );

  await t.test(
    'profile is denied in server HTML without a valid session or when verification fails',
    async () => {
      for (const status of [401, 503]) {
        profileSessionStatus = status;
        const response = await fetch(`${origin}/profile`, {
          headers: { cookie: 'aptus-test-session=fictional-session' },
        });
        const html = await response.text();
        assert(html.includes('Sign in to view your profile'));
        assert(!html.includes('id="profile-fields"'));
        assert.match(response.headers.get('cache-control') ?? '', /no-store/);
      }
      profileSessionStatus = 401;
    },
  );

  await t.test(
    'sign-in uses its own responsive page and keeps provider errors out of the header',
    async () => {
      await expect(page.locator('header #google-sign-in')).toHaveCount(0);
      await page.locator('.header-signin').click();
      await expect(
        page.getByRole('heading', { name: 'Sign in to Hodivo' }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Continue with Google' }),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Continue browsing jobs' }),
      ).toBeVisible();
      for (const width of [390, 834, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        const bounds = await page.locator('.signin-panel').boundingBox();
        assert(bounds && bounds.width <= 440);
      }
      await page.route('**/api/auth/sign-in/social', async (route) => {
        assert.deepEqual(route.request().postDataJSON(), {
          provider: 'google',
        });
        await setTimeout(100);
        await route.fulfill({
          status: 503,
          json: {
            error:
              'Sign-in is temporarily unavailable. Please try again shortly.',
          },
        });
      });
      const google = page.locator('main #google-sign-in');
      await google.click();
      await expect(google).toBeDisabled();
      await expect(page.locator('main [role="alert"]')).toContainText(
        'Sign-in is temporarily unavailable',
      );
      await expect(google).toBeEnabled();
      await expect(page.locator('header [role="alert"]')).toHaveCount(0);
      await google.click();
      await expect(google).toBeDisabled();
      await expect(google).toBeEnabled();
      await expect(page.locator('main [role="alert"]')).toContainText(
        'Sign-in is temporarily unavailable',
      );
      const passkey = page.getByRole('button', {
        name: 'Sign in with a passkey',
      });
      await expect(passkey).toBeDisabled();
      await page.route('**/api/auth/passkey/status', (route) =>
        route.fulfill({ json: { enabled: true, recent: false } }),
      );
      await page.reload();
      await expect(passkey).toBeEnabled();
      await page.route(
        '**/api/auth/passkey/generate-authenticate-options',
        (route) =>
          route.fulfill({
            status: 503,
            json: { error: 'Passkey service is temporarily unavailable.' },
          }),
      );
      await passkey.click();
      await expect(page.locator('main [role="alert"]')).toHaveText(
        'Passkey service is temporarily unavailable.',
      );
      await expect(passkey).toBeEnabled();
      await page.getByRole('link', { name: 'Continue browsing jobs' }).click();
      await expect(page.locator('[data-job-card]')).toHaveCount(1);
    },
  );

  await t.test(
    'signed-in people can still reach passkey management and sign out',
    async () => {
      profileSessionStatus = 200;
      await page.context().addCookies([
        {
          name: 'aptus-test-session',
          value: 'fictional-session',
          url: origin,
        },
      ]);
      await page.route('**/api/auth/get-session', (route) =>
        route.fulfill({
          json: { user: { id: 'fictional-account', name: 'Example User' } },
        }),
      );
      await page.route('**/api/auth/passkey/status', (route) =>
        route.fulfill({ json: { enabled: true, recent: true } }),
      );
      await page.route('**/api/auth/passkey/list-user-passkeys', (route) =>
        route.fulfill({ json: [] }),
      );
      await page.route('**/api/auth/sign-out', (route) =>
        route.fulfill({ json: { ok: true } }),
      );
      await page.goto(origin);
      for (const width of [390, 834, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.locator('.account-avatar')).toBeVisible();
        await page.locator('.account-avatar').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.account-name')).toHaveText('Example User');
        await expect(
          page.getByRole('link', { name: 'Your profile', exact: true }),
        ).toBeVisible();
        const popover = await page.locator('.account-popover').boundingBox();
        assert(popover && popover.x >= 0 && popover.x + popover.width <= width);
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        await page.keyboard.press('Escape');
        await expect(page.locator('.account-menu')).not.toHaveAttribute('open');
        await expect(page.locator('.account-avatar')).toBeFocused();
      }
      await page.locator('.account-avatar').click();
      await page.getByRole('heading', { name: 'Jobs', exact: true }).click();
      await expect(page.locator('.account-menu')).not.toHaveAttribute('open');
      await page.locator('.account-avatar').click();
      await page
        .getByRole('link', { name: 'Your profile', exact: true })
        .click();
      await expect(page).toHaveURL(`${origin}/profile`);
      await expect(page.locator('#profile-fields')).toBeVisible();
      await expect(page.locator('.account-menu')).not.toHaveAttribute('open');
      await page.locator('.account-avatar').click();
      await page.route('**/api/auth/sign-out', (route) =>
        route.fulfill({ status: 503, json: {} }),
      );
      await page.locator('#sign-out').click();
      await expect(page.locator('#header-auth-error')).toBeVisible();
      await expect(page.locator('#sign-out')).toBeEnabled();
      await expect(page.locator('.account-avatar')).toBeVisible();
      await page.route('**/api/auth/sign-out', (route) =>
        route.fulfill({ json: { ok: true } }),
      );
      await page.locator('#sign-out').click();
      await expect(page.locator('.header-signin')).toBeFocused();
      await expect(page.locator('.account-menu')).toHaveCount(0);
      await expect(page.locator('#profile-fields')).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: 'Sign in to view your profile' }),
      ).toBeVisible();
      await page.reload();
      await page.locator('.account-avatar').click();
      await page
        .getByRole('link', { name: 'Sign-in & security', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: 'Add a passkey' }),
      ).toBeVisible();
      await page.locator('#account-sign-out').click();
      await expect(
        page.getByRole('button', { name: 'Continue with Google' }),
      ).toBeVisible();
      profileSessionStatus = 401;
      await page.route('**/api/auth/get-session', (route) =>
        route.fulfill({
          status: 401,
          json: { error: 'Please sign in again.' },
        }),
      );
      await page.goto(`${origin}/profile`);
      await expect(page.locator('#profile-fields')).toHaveCount(0);
    },
  );

  await t.test(
    'mobile keeps a compact feed and opens details from the card',
    async () => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto(origin);
      await expect(
        page.getByRole('form', { name: 'All jobs layout' }),
      ).toBeHidden();
      const row = page.locator('[data-job-card]').first();
      await expect(row.locator('[data-job-extra]')).toBeHidden();
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(row.locator('[data-job-title] a')).toHaveCSS(
          'color',
          'rgb(29, 29, 31)',
        );
      }
      await page.getByRole('button', { name: 'Switch to dark mode' }).click();
      await expect(row.locator('[data-job-title] a')).toHaveCSS(
        'color',
        'rgb(245, 245, 247)',
      );
      await page.getByRole('button', { name: 'Switch to light mode' }).click();
      await expect(row.locator('[data-job-title] a')).toHaveCSS(
        'color',
        'rgb(29, 29, 31)',
      );
      await expect(row.getByRole('link', { name: job.postName })).toBeVisible();
      await row.click({ position: { x: 8, y: 8 } });
      await expect(page.locator('.job-detail h1')).toHaveText(job.postName);
      await page.goBack();
      await expect(row).toBeVisible();
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 1440, height: 900 });
    },
  );

  await t.test(
    'Jobs directory controls preserve filters through sorting, pagination and Back',
    async () => {
      await page.goto(`${origin}/jobs`);
      await page
        .getByRole('searchbox', { name: 'Search all jobs' })
        .fill('Technical');
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await expect(page.locator('[data-job-card]')).toHaveCount(6);
      const layouts = page.getByRole('form', { name: 'All jobs layout' });
      await layouts.getByRole('button', { name: 'Cards', exact: true }).click();
      await expect(page).toHaveURL(/layout=cards/);
      await page
        .getByRole('group', { name: 'Qualification' })
        .getByRole('button', { name: 'Diploma', exact: true })
        .click();
      await expect(page).toHaveURL(/qualification=DIPLOMA/);
      await page
        .getByRole('group', { name: 'Sort all jobs' })
        .getByRole('button', { name: 'Closing soon', exact: true })
        .click();
      await expect(page).toHaveURL(/sort=soonest/);
      await page.getByRole('link', { name: 'Next page' }).click();
      await expect(page).toHaveURL(/page=2/);
      await expect(page.locator('[data-job-card]')).toHaveCount(1);
      const params = new URL(page.url()).searchParams;
      assert.equal(params.get('q'), 'Technical');
      assert.equal(params.get('qualification'), 'DIPLOMA');
      assert.equal(params.get('sort'), 'soonest');
      assert.equal(params.get('layout'), 'cards');
      await page.locator('[data-job-title] a').click();
      await expect(page.locator('.job-detail h1')).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('searchbox')).toHaveValue('Technical');
      await expect(
        page
          .getByRole('group', { name: 'Qualification' })
          .getByRole('button', { name: 'Diploma', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page
          .getByRole('group', { name: 'Sort all jobs' })
          .getByRole('button', { name: 'Closing soon', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('searchbox').fill('no-such-job');
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: 'No jobs match your search' }),
      ).toBeVisible();
      await page
        .getByRole('link', { name: 'Clear search and filter' })
        .first()
        .click();
      await expect(page.locator('[data-job-card]')).toHaveCount(1);
      for (const width of [390, 834, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
      }
      const plain = await browser.newContext({ javaScriptEnabled: false });
      try {
        const noJs = await plain.newPage();
        await noJs.goto(`${origin}/jobs`);
        await noJs.getByRole('searchbox').fill('Technical');
        await noJs
          .getByRole('group', { name: 'Qualification' })
          .getByRole('button', { name: 'Diploma', exact: true })
          .click();
        await expect(noJs.locator('[data-job-card]')).toHaveCount(6);
        await noJs
          .getByRole('group', { name: 'Sort all jobs' })
          .getByRole('button', { name: 'Closing soon', exact: true })
          .click();
        await expect(noJs).toHaveURL(/sort=soonest/);
        await expect(noJs.getByRole('searchbox')).toHaveValue('Technical');
        await noJs
          .getByRole('form', { name: 'All jobs layout', exact: true })
          .getByRole('button', { name: 'Cards', exact: true })
          .click();
        await expect(noJs).toHaveURL(/layout=cards/);
        await expect(noJs.locator('[data-job-card]')).toHaveCount(6);
      } finally {
        await plain.close();
      }
    },
  );
});
