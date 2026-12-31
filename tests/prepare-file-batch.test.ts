import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { chromium, expect } from 'playwright/test';

const origin = process.env.APTUS_PREPARE_FILE_TEST_ORIGIN;
const localChrome =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** Width and height from a JPEG's start-of-frame marker. */
function jpegSize(bytes: Uint8Array) {
  for (let i = 2; i < bytes.length;) {
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2)
      return [
        (bytes[i + 7] << 8) | bytes[i + 8],
        (bytes[i + 5] << 8) | bytes[i + 6],
      ];
    i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
  }
}

test(
  'several photos become smaller JPGs at their own width and height, in one zip',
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
      let workers = 0;
      page.on('worker', () => workers++);
      // This checks shrinking. The auto-crop model can take these striped
      // pictures for pages, so it is kept out; edge detection leaves them be.
      await page.route('**/*.bin', (route) => route.abort());
      await page.goto(`${origin}/tools/prepare-file`, {
        waitUntil: 'networkidle',
      });
      // Two photo-like images (soft gradient plus grain) and one flat graphic.
      const photos = await page.evaluate(() =>
        [
          [2400, 1600, 24],
          [900, 1200, 24],
          [600, 600, 0],
        ].map(([width, height, grain]) => {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext('2d')!;
          const image = context.createImageData(width, height);
          let seed = 7;
          for (let i = 0; i < image.data.length; i += 4) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const noise = grain ? (seed >>> 24) % grain : 0;
            const x = (i / 4) % width;
            image.data.set([(x % 200) + noise, 90 + noise, 160, 255], i);
          }
          context.putImageData(image, 0, 0);
          return canvas.toDataURL('image/png').split(',')[1];
        }),
      );
      await page.locator('input[type="file"]').setInputFiles(
        photos.map((data) => ({
          name: 'photo.png',
          mimeType: 'image/png',
          buffer: Buffer.from(data, 'base64'),
        })),
      );
      await page.getByRole('button', { name: 'Smaller photos' }).click();
      const zipLink = page.getByRole('link', { name: /Download all \(ZIP\)/ });
      await expect(zipLink).toBeVisible({ timeout: 30_000 });
      const saving = page.waitForEvent('download');
      await zipLink.click();
      await page
        .getByRole('link', { name: 'Download without signing in' })
        .click();
      const download = await saving;
      assert.equal(download.suggestedFilename(), 'HODIVO_photos_200kb.zip');
      const files = unzipSync(readFileSync((await download.path())!));
      assert.deepEqual(Object.keys(files), [
        'HODIVO_photo_200kb.jpg',
        'HODIVO_photo_200kb (2).jpg',
        'HODIVO_photo_200kb.png',
      ]);
      const [first, second, flat] = Object.values(files);
      assert.deepEqual([first, second].map(jpegSize), [
        [2400, 1600],
        [900, 1200],
      ]);
      const originals = photos.map((data) => Buffer.from(data, 'base64'));
      for (const [index, bytes] of [first, second, flat].entries()) {
        assert.ok(bytes.length <= 200_000);
        assert.ok(bytes.length <= originals[index].length, 'must not grow');
      }
      assert.ok(workers >= 1, 'photos are shrunk off the page');
      // A JPG would be bigger than this graphic, so it is left as it was.
      assert.deepEqual(Buffer.from(flat), originals[2]);
    } finally {
      await browser.close();
    }
  },
);
