import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromium, expect, type Page } from 'playwright/test';

const origin = process.env.APTUS_PREPARE_FILE_TEST_ORIGIN;
const localChrome =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpEKgAAAABJRU5ErkJggg==',
  'base64',
);

const handle = (page: Page, number: number) =>
  page.getByRole('button', { name: new RegExp(`^Page ${number}, .*drag`) });
const order = (page: Page) =>
  page
    .getByRole('list', { name: 'Page order' })
    .locator('[title]')
    .evaluateAll((items) => items.map((item) => item.getAttribute('title')));

async function center(page: Page, number: number) {
  const box = await handle(page, number).boundingBox();
  assert.ok(box);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test(
  'photos reorder by keyboard and by press-and-hold, can be removed, and a swipe scrolls',
  { skip: !origin && 'Set APTUS_PREPARE_FILE_TEST_ORIGIN.' },
  async () => {
    const browser = await chromium.launch({
      executablePath:
        !existsSync(chromium.executablePath()) && existsSync(localChrome)
          ? localChrome
          : undefined,
    });
    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 700 },
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      await page.goto(`${origin}/tools/prepare-file`, {
        waitUntil: 'networkidle',
      });
      await page.locator('input[type="file"]').setInputFiles(
        ['a.png', 'b.png', 'c.png'].map((name) => ({
          name,
          mimeType: 'image/png',
          buffer: pixel,
        })),
      );

      // Keyboard: pick up, move one place, drop.
      await handle(page, 1).focus();
      for (const key of ['Space', 'ArrowRight', 'Space']) {
        await page.keyboard.press(key);
        await page.waitForTimeout(300);
      }
      assert.deepEqual(await order(page), ['b.png', 'a.png', 'c.png']);

      await handle(page, 1).scrollIntoViewIfNeeded();
      const cdp = await context.newCDPSession(page);
      const touch = async (type: string, x?: number, y?: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type: type as 'touchStart',
          touchPoints: x === undefined ? [] : [{ x, y: y! }],
        });

      // Swipe at once: the page scrolls and the order stays.
      const start = await center(page, 1);
      const scrolled = await page.evaluate(() => window.scrollY);
      await touch('touchStart', start.x, start.y);
      for (let step = 1; step <= 6; step++)
        await touch('touchMove', start.x, start.y - step * 25);
      await touch('touchEnd');
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(scrolled);
      assert.deepEqual(await order(page), ['b.png', 'a.png', 'c.png']);

      // Hold, then move: the photo moves.
      await page.waitForTimeout(800);
      await handle(page, 1).scrollIntoViewIfNeeded();
      const from = await center(page, 1);
      const to = await center(page, 2);
      await touch('touchStart', from.x, from.y);
      await page.waitForTimeout(400);
      for (let step = 1; step <= 6; step++) {
        await touch(
          'touchMove',
          from.x + ((to.x - from.x) * step) / 6,
          from.y + ((to.y - from.y) * step) / 6,
        );
        await page.waitForTimeout(40);
      }
      await touch('touchEnd');
      await expect.poll(() => order(page)).toEqual(['a.png', 'b.png', 'c.png']);

      // Remove: that photo leaves and focus stays in the same place.
      // dnd-kit swallows clicks for a moment after a drag ends.
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Remove page 2, b.png' }).click();
      await expect.poll(() => order(page)).toEqual(['a.png', 'c.png']);
      await expect(
        page.getByRole('button', { name: 'Remove page 2, c.png' }),
      ).toBeFocused();

      // With one photo left, its remove button still holds the focus.
      await page.getByRole('button', { name: 'Remove page 2, c.png' }).click();
      await expect(
        page.getByRole('button', { name: 'Remove page 1, a.png' }),
      ).toBeFocused();
    } finally {
      await browser.close();
    }
  },
);
