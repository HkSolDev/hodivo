import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromium, expect } from 'playwright/test';

const origin = process.env.APTUS_PREPARE_FILE_TEST_ORIGIN;
const localChrome =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test(
  'one photo can be cropped by hand, and Reset brings it back',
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
      await page.getByRole('button', { name: 'Smaller photos' }).click();
      const second = page.getByRole('button', { name: /^Preview hodivo_p2/ });
      const openCrop = async () => {
        await second.click({ timeout: 30_000 });
        await dialog.getByRole('button', { name: 'Crop', exact: true }).click();
        // Wait for the photo itself: the box has no size before it loads.
        await expect
          .poll(async () => {
            const photo = dialog.getByAltText('Photo to crop');
            return (await photo.boundingBox())?.height ?? 0;
          })
          .toBeGreaterThan(100);
      };

      // Keyboard: half the width off the right.
      await openCrop();
      const corner = dialog.getByRole('button', {
        name: 'Bottom right corner',
      });
      for (let step = 0; step < 10; step++)
        await corner.press('Shift+ArrowLeft');
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(
        dialog.getByRole('button', { name: 'Crop', exact: true }),
      ).toBeFocused();
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect(second.getByText('600 × 1600 px')).toBeVisible({
        timeout: 30_000,
      });
      await expect(second.getByText(/Cropped/)).toBeVisible();
      // The other photo is untouched.
      await expect(
        page
          .getByRole('button', { name: /^Preview hodivo_p1/ })
          .getByText('1200 × 1600 px'),
      ).toBeVisible();

      // The box is remembered, and Reset then Done restores the original.
      await openCrop();
      const frame = await dialog.getByTestId('crop-box').boundingBox();
      const photo = await dialog.getByAltText('Photo to crop').boundingBox();
      assert.ok(Math.abs(frame!.width - photo!.width / 2) < 4);
      await dialog.getByRole('button', { name: 'Reset' }).click();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect(second.getByText('1200 × 1600 px')).toBeVisible({
        timeout: 30_000,
      });

      // Mouse or finger: drag the top left corner to the middle.
      await openCrop();
      const handle = await dialog
        .getByRole('button', { name: 'Top left corner' })
        .boundingBox();
      const area = await dialog.getByAltText('Photo to crop').boundingBox();
      await page.mouse.move(handle!.x + 22, handle!.y + 22);
      await page.mouse.down();
      await page.mouse.move(
        handle!.x + 22 + area!.width / 2,
        handle!.y + 22 + area!.height / 2,
        { steps: 5 },
      );
      await page.mouse.up();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(dialog.getByRole('button', { name: 'Crop' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect(
        second.getByText(/^(59\d|60\d) × (79\d|80\d) px$/),
      ).toBeVisible({ timeout: 30_000 });
    } finally {
      await browser.close();
    }
  },
);
