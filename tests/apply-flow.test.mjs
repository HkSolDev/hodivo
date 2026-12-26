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

test('sign-in prompts preserve Apply tracking and public resource access', async (t) => {
  const result = await build({
    entryPoints: ['tests/fixtures/apply-flow.tsx'],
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
    define: {
      'process.env.NODE_ENV': '"development"',
      'process.env.NEXT_PUBLIC_HODIVO_LOCAL_SIGN_IN': 'undefined',
    },
  });

  const server = createServer((req, res) => {
    if (req.url === '/bundle.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(result.outputFiles[0].text);
    } else if (req.url === '/paper.pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.end('%PDF-1.4');
    } else if (req.url?.startsWith('/official-apply')) {
      res.setHeader('Content-Type', 'text/html');
      res.end('<h1>Official Application Portal</h1>');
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
  const officialUrl = `${origin}/official-apply`;
  const jobPath = `/jobs/test-job-1?official=${encodeURIComponent(officialUrl)}`;

  const browser = await chromium.launch({
    executablePath: existsSync(chromium.executablePath())
      ? chromium.executablePath()
      : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  t.after(() => browser.close());

  // 1. Simulated Google sign-in return -> 1 Apply API call + same-tab navigation.
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    let signedIn = false;
    let applyCalls = 0;

    await page.route('**/api/auth/get-session', async (route) => {
      if (signedIn) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            user: { id: 'u1', name: 'Test User' },
            needsRefresh: false,
          }),
        });
      } else {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: '{}',
        });
      }
    });

    await page.route('**/api/auth/sign-in/social', async (route) => {
      signedIn = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ url: `${origin}/` }),
      });
    });

    await page.route('**/api/applied-jobs/job-1', async (route) => {
      applyCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          applied: true,
          appliedAt: '2026-12-13T07:30:00.000Z',
        }),
      });
    });

    await page.goto(`${origin}${jobPath}`);
    await page.getByRole('button', { name: 'Apply on official site' }).click();

    await expect(
      page.getByRole('heading', { name: 'Find this job again later' }),
    ).toBeVisible();
    await expect(
      page.getByText(
        'Sign in with Google to add this job to your Applied list, then continue to the official application.',
      ),
    ).toBeVisible();

    await Promise.all([
      page.waitForURL(`${officialUrl}`),
      page.getByRole('button', { name: 'Continue with Google' }).click(),
    ]);

    assert.equal(applyCalls, 1);
    await expect(
      page.getByRole('heading', { name: 'Official Application Portal' }),
    ).toBeVisible();
    await context.close();
  }

  // 2. Guest continuation + second Apply in same tab skips popup.
  {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.route('**/api/auth/get-session', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{}',
      });
    });

    await page.goto(`${origin}${jobPath}`);
    await page.getByRole('button', { name: 'Apply on official site' }).click();
    await expect(
      page.getByRole('heading', { name: 'Find this job again later' }),
    ).toBeVisible();

    const [popup1] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Apply as guest' }).click(),
    ]);
    await popup1.waitForLoadState();
    assert.equal(popup1.url(), officialUrl);
    await popup1.close();

    // Second click in same tab goes straight to official form without popup.
    const [popup2] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: 'Apply on official site' }).click(),
    ]);
    await popup2.waitForLoadState();
    assert.equal(popup2.url(), officialUrl);
    await popup2.close();
    await expect(
      page.getByRole('heading', { name: 'Find this job again later' }),
    ).toHaveCount(0);
    await context.close();
  }

  // 3. Tracking failure keeps official link usable.
  {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.route('**/api/auth/get-session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: 'u1', name: 'Test User' },
          needsRefresh: false,
        }),
      });
    });

    await page.route('**/api/applied-jobs/job-1', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Storage unavailable' }),
      });
    });

    await page.goto(`${origin}${jobPath}`);
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: 'Apply on official site' }).click(),
    ]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), officialUrl);
    await popup.close();

    await expect(page.getByRole('alert')).toContainText(
      'You can still use the official link below.',
    );
    await expect(
      page.getByRole('link', { name: 'Open official application page' }),
    ).toHaveAttribute('href', officialUrl);
    await context.close();
  }

  // 4. Delayed session response: official link usable immediately, Apply waits for confirmed sign-in.
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    let releaseSession;
    const sessionGate = new Promise((resolve) => {
      releaseSession = resolve;
    });
    let applyCalls = 0;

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

    await page.route('**/api/applied-jobs/job-1', async (route) => {
      applyCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          applied: true,
          appliedAt: '2026-12-13T07:30:00.000Z',
        }),
      });
    });

    await page.goto(`${origin}${jobPath}`);
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: 'Apply on official site' }).click(),
    ]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), officialUrl);
    await popup.close();

    // Must not call Apply before session is confirmed.
    assert.equal(applyCalls, 0);

    // Confirm session -> queued Apply fires once.
    releaseSession();
    await expect(page.getByRole('status')).toContainText('Marked as applied.');
    assert.equal(applyCalls, 1);
    await context.close();
  }
  // Guests can dismiss the shared prompt, open the official result, or download.
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    let signedIn = false;
    const resultPath = `/exam-updates/test-result?official=${encodeURIComponent(officialUrl)}`;
    await page.route('**/api/auth/get-session', (route) =>
      signedIn
        ? route.fulfill({
            json: {
              user: { id: 'u1', name: 'Test User' },
              needsRefresh: false,
            },
          })
        : route.fulfill({ status: 401, json: {} }),
    );
    await page.route('**/api/auth/sign-in/social', (route) => {
      signedIn = true;
      return route.fulfill({ json: { url: origin + '/' } });
    });
    await page.goto(origin + resultPath);
    const result = page.getByRole('link', { name: 'Check result' });
    const dialog = page.getByRole('dialog');
    await result.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(result).toBeFocused();
    await result.click();
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      dialog
        .getByRole('link', { name: 'Open official site without signing in' })
        .click(),
    ]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), officialUrl);
    await popup.close();
    await page.getByRole('link', { name: 'Download PDF' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('link', { name: 'Download without signing in' }).click(),
    ]);
    assert.equal(download.suggestedFilename(), 'paper.pdf');

    await page.getByRole('link', { name: 'Download prepared file' }).click();
    await expect(dialog.getByRole('heading')).toHaveText(
      'Download your prepared file',
    );
    const signInLink = dialog.getByRole('link', {
      name: 'Sign in with Google',
    });
    await expect(signInLink).toHaveAttribute('target', '_blank');
    await expect(signInLink).toHaveAttribute('href', '/sign-in');
    const [prepared] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('link', { name: 'Download without signing in' }).click(),
    ]);
    assert.equal(prepared.suggestedFilename(), 'prepared.pdf');

    const preparedLink = page.getByRole('link', {
      name: 'Download prepared file',
    });
    await preparedLink.click();
    await expect(dialog.getByRole('heading')).toHaveText(
      'Download your prepared file',
    );
    signedIn = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByLabel('Your account')).toBeVisible();
    await expect(signInLink).toBeHidden();
    await expect(
      dialog.getByRole('link', { name: 'Download file' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    const [directDownload] = await Promise.all([
      page.waitForEvent('download'),
      preparedLink.click(),
    ]);
    assert.equal(directDownload.suggestedFilename(), 'prepared.pdf');
    await expect(dialog).toBeHidden();
    signedIn = false;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByLabel('Your account')).toBeHidden();

    await result.click();
    const returned = page.waitForEvent('framenavigated', {
      predicate: (frame) =>
        frame === page.mainFrame() && frame.url() === origin + resultPath,
    });
    await dialog.getByRole('button', { name: 'Continue with Google' }).click();
    await returned;
    const [signedInPopup] = await Promise.all([
      page.waitForEvent('popup'),
      result.click(),
    ]);
    await signedInPopup.waitForLoadState();
    assert.equal(signedInPopup.url(), officialUrl);
    await context.close();
  }
});
