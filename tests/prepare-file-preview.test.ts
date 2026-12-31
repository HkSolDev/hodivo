import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromium, expect } from 'playwright/test';

const origin = process.env.APTUS_PREPARE_FILE_TEST_ORIGIN;
const localChrome =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test(
  'photos and PDF pages open full screen, and Done applies the slider’s limit',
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
      await page.goto(`${origin}/tools/prepare-file`, {
        waitUntil: 'networkidle',
      });
      const photos = await page.evaluate(() =>
        [1, 2].map(() => {
          const canvas = document.createElement('canvas');
          canvas.width = 1200;
          canvas.height = 1600;
          const context = canvas.getContext('2d')!;
          for (let i = 0; i < 4000; i++) {
            context.fillStyle = `hsl(${i * 7} 60% 45%)`;
            context.fillRect((i * 97) % 1180, (i * 53) % 1580, 30, 20);
          }
          return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
        }),
      );
      await page.locator('input[type="file"]').setInputFiles(
        photos.map((data, index) => ({
          name: `p${index + 1}.jpg`,
          mimeType: 'image/jpeg',
          buffer: Buffer.from(data, 'base64'),
        })),
      );
      const dialog = page.getByRole('dialog', { name: 'Preview' });
      const limit = page.getByLabel('Maximum file size');

      // One PDF: every page, one under the other.
      await page.getByRole('button', { name: /^Page 2, p2.jpg/ }).click();
      await expect(dialog.getByRole('img')).toHaveCount(2, { timeout: 30_000 });
      await dialog.getByRole('button', { name: 'Zoom in' }).press('Enter');
      await expect(
        dialog.getByRole('button', { name: 'Fit to screen' }),
      ).toBeVisible();
      // Closing without Done keeps the old limit.
      await dialog.getByRole('slider').fill('300');
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect(dialog).toBeHidden();
      await expect(limit).toHaveValue('500');

      // Smaller photos: one at a time, opened from the keyboard.
      await page.getByRole('button', { name: 'Smaller photos' }).click();
      await page.getByRole('button', { name: /^Page 1, p1.jpg/ }).focus();
      await page.keyboard.press('Enter');
      await expect(dialog.getByText('1 of 2')).toBeVisible();
      await dialog.getByRole('slider').fill('150');
      const size = dialog.getByTestId('preview-size');
      await expect
        .poll(async () => Number((await size.textContent())?.split(' ')[0]), {
          timeout: 30_000,
        })
        .toBeLessThanOrEqual(150);
      // A limit that cannot be reached is said plainly.
      await dialog.getByRole('slider').fill('30');
      await expect(
        dialog.getByText('Can’t reach 30 KB at full width and height'),
      ).toBeVisible({ timeout: 30_000 });
      await dialog.getByRole('slider').fill('150');
      await dialog.getByRole('button', { name: 'Next photo' }).click();
      await expect(dialog.getByText('2 of 2')).toBeVisible();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(dialog).toBeHidden();
      assert.equal(await limit.inputValue(), '150');
      // The whole result card opens its preview, and says what it holds.
      const card = page.getByRole('button', { name: /^Preview HODIVO_p2/ });
      await expect(card.getByText('p2.jpg')).toBeVisible({ timeout: 30_000 });
      await expect(card.getByText(/% smaller$/)).toBeVisible();
      await card.getByText('1200 × 1600 px').click({ timeout: 30_000 });
      await expect(dialog.getByText('2 of 2')).toBeVisible();
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      // A limit it cannot reach is warned about on the card itself.
      await limit.fill('30');
      await expect(
        card.getByText('Can’t reach 30 KB at full size'),
      ).toBeVisible({ timeout: 30_000 });
    } finally {
      await browser.close();
    }
  },
);
