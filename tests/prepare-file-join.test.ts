import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromium, expect } from 'playwright/test';

const origin = process.env.APTUS_PREPARE_FILE_TEST_ORIGIN;
const localChrome =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test(
  'two photos are joined onto one page, in the layout the person picks',
  { skip: !origin && 'Set APTUS_PREPARE_FILE_TEST_ORIGIN.' },
  async () => {
    const browser = await chromium.launch({
      executablePath:
        !existsSync(chromium.executablePath()) && existsSync(localChrome)
          ? localChrome
          : undefined,
    });
    try {
      const page = await browser.newPage();
      // This checks joining, so the pictures must not be auto-cropped.
      await page.route('**/*.bin', (route) => route.abort());
      await page.goto(`${origin}/tools/prepare-file`, {
        waitUntil: 'networkidle',
      });
      const photos = (await page.evaluate(`['#468', '#864'].map(function (c) {
        var canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 500;
        var x = canvas.getContext('2d');
        x.fillStyle = c;
        x.fillRect(0, 0, 800, 500);
        return canvas.toDataURL('image/jpeg').split(',')[1];
      })`)) as string[];
      await page.locator('input[type="file"]').setInputFiles(
        photos.map((data, index) => ({
          name: `side${index + 1}.jpg`,
          mimeType: 'image/jpeg',
          buffer: Buffer.from(data, 'base64'),
        })),
      );
      // The "?" explains the choices, on tap as well as hover.
      const tip = page.getByRole('tooltip').filter({ hasText: 'Join photos:' });
      await expect(tip).toBeHidden();
      const help = page.getByRole('button', { name: 'Help: what you get' });
      await help.hover();
      await expect(tip).toBeVisible();
      await page.mouse.move(0, 0);
      await help.click();
      await page.mouse.move(0, 0);
      await expect(tip).toBeVisible();
      await help.press('Escape');
      await expect(tip).toBeHidden();
      await expect(help).toBeFocused();
      await page.getByRole('button', { name: 'Join photos' }).click();
      const shows = (text: string) =>
        expect(page.getByText(text)).toBeVisible({ timeout: 30_000 });
      // Wide photos start top and bottom.
      await shows('800 × 1024 px · one page');
      const pressed = (name: string) =>
        expect(page.getByRole('button', { name })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
      await pressed('Top and bottom');
      await page.getByRole('button', { name: 'Side by side' }).click();
      await shows('1624 × 500 px · one page');
      // Card-shaped photos get a hint, and the person still chooses.
      await shows('These look like a card. Try ID card size.');
      await page.getByRole('button', { name: 'ID card size' }).click();
      await shows('2480 × 3508 px · one page');
      await page.getByRole('button', { name: 'Swap order' }).click();
      await shows('2480 × 3508 px · one page');
      await pressed('ID card size');

      await page.getByRole('button', { name: 'View full screen' }).click();
      const dialog = page.getByRole('dialog', { name: 'Preview' });
      await expect(dialog.getByRole('img')).toBeVisible({ timeout: 30_000 });
      await expect(dialog.getByRole('button', { name: /Crop/ })).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Close preview' }).click();

      const saving = page.waitForEvent('download');
      await page.getByRole('link', { name: /Download JPG/ }).click();
      await page
        .getByRole('link', { name: 'Download without signing in' })
        .click();
      assert.equal(
        (await saving).suggestedFilename(),
        'HODIVO_joined_500kb.jpg',
      );
      // Back to the other choices.
      await page.getByRole('button', { name: 'Smaller photos' }).click();
      await expect(
        page.getByRole('group', { name: 'Page layout' }),
      ).toBeHidden();
    } finally {
      await browser.close();
    }
  },
);

test(
  'very thin and see-through pictures do not break auto-crop',
  { skip: !origin && 'Set APTUS_PREPARE_FILE_TEST_ORIGIN.' },
  async () => {
    const browser = await chromium.launch({
      executablePath:
        !existsSync(chromium.executablePath()) && existsSync(localChrome)
          ? localChrome
          : undefined,
    });
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(`${origin}/tools/prepare-file`, {
        waitUntil: 'networkidle',
      });
      const data = (await page.evaluate(`(function () {
        var canvas = document.createElement('canvas');
        canvas.width = 4000;
        canvas.height = 1;
        canvas.getContext('2d').fillRect(0, 0, 2000, 1);
        return canvas.toDataURL('image/png').split(',')[1];
      })()`)) as string;
      await page.locator('input[type="file"]').setInputFiles({
        name: 'thin.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
      await expect(page.getByText(/0 of 1 cropped/)).toBeVisible({
        timeout: 30_000,
      });
      assert.deepEqual(
        errors.filter((text) => text.includes('getImageData')),
        [],
      );
    } finally {
      await browser.close();
    }
  },
);
