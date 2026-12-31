import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromium, expect } from 'playwright/test';

const origin = process.env.APTUS_PREPARE_FILE_TEST_ORIGIN;
const localChrome =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test(
  'Auto-crop finds documents, for one photo or all, and can be undone',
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
      const outside: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.protocol.startsWith('http') && url.origin !== origin) {
          outside.push(url.href);
        }
      });
      let workers = 0;
      page.on('worker', (worker) => {
        if (!worker.url().includes('pdf.worker')) workers++;
      });
      const modelRequests: string[] = [];
      const mlCode: string[] = [];
      page.context().on('response', async (response) => {
        const url = response.url();
        if (url.endsWith('doccornernet_lean.bin')) modelRequests.push(url);
        if (!url.endsWith('.js')) return;
        const text = await response.text().catch(() => '');
        // The inference engine itself, not merely a mention of the model.
        if (text.includes('weights_len')) mlCode.push(url);
      });
      // A silent fall back to edge detection must fail this test.
      const failures: string[] = [];
      page.on('console', (message) => {
        if (/auto-crop model failed|worker could not/i.test(message.text())) {
          failures.push(message.text());
        }
      });
      // It is fetched as the page opens, before any photo is chosen.
      await page.reload({ waitUntil: 'load' });
      await expect.poll(() => modelRequests.length).toBe(1);
      // A white page on a dark table, one straight and one a little tilted.
      const photos = (await page.evaluate(`[0, 60].map(function (tilt) {
        var c = document.createElement('canvas');
        c.width = 1200;
        c.height = 1600;
        var x = c.getContext('2d');
        x.fillStyle = '#3b2f27';
        x.fillRect(0, 0, 1200, 1600);
        x.fillStyle = '#f4f2ec';
        x.beginPath();
        x.moveTo(200 + tilt, 250);
        x.lineTo(1000, 250 + tilt);
        x.lineTo(1000 - tilt, 1350);
        x.lineTo(200, 1350 - tilt);
        x.fill();
        x.strokeStyle = '#333';
        x.lineWidth = 8;
        for (var i = 0; i < 12; i++) {
          x.beginPath();
          x.moveTo(330, 420 + i * 65);
          x.lineTo(860, 420 + i * 65);
          x.stroke();
        }
        return c.toDataURL('image/jpeg', 0.95).split(',')[1];
      })`)) as string[];
      await page.locator('input[type="file"]').setInputFiles(
        photos.map((data, index) => ({
          name: `p${index + 1}.jpg`,
          mimeType: 'image/jpeg',
          buffer: Buffer.from(data, 'base64'),
        })),
      );
      await page.getByRole('button', { name: 'Smaller photos' }).click();
      const card = (n: number) =>
        page.getByRole('button', {
          name: new RegExp(`^Preview HODIVO_p${n}_`),
        });

      // On by default: new photos are cut without pressing anything, in workers.
      await expect(page.getByText('2 of 2 cropped')).toBeVisible({
        timeout: 30_000,
      });
      for (const n of [1, 2]) {
        await expect(card(n).getByText(/Cropped/)).toBeVisible({
          timeout: 30_000,
        });
      }
      assert.ok(workers >= 2, 'edges are found off the page');
      // Nothing left for the button to do, so it is not there.
      await expect(
        page.getByRole('button', { name: 'Auto-crop all' }),
      ).toBeHidden();
      await page.getByRole('button', { name: 'Undo auto-crop' }).click();
      await expect(card(1).getByText('1200 × 1600 px')).toBeVisible({
        timeout: 30_000,
      });

      // Undone photos are not cut again, until asked.
      await expect(page.getByText('2 of 2 cropped')).toBeHidden();
      await page.getByRole('button', { name: 'Auto-crop all' }).click();
      await expect(card(2).getByText(/Cropped/)).toBeVisible({
        timeout: 30_000,
      });
      await page.getByRole('button', { name: 'Undo auto-crop' }).click();

      // One photo: Auto-crop only moves the box; Done cuts.
      await card(1).click();
      const dialog = page.getByRole('dialog', { name: 'Preview' });
      await dialog.getByRole('button', { name: 'Crop', exact: true }).click();
      await dialog.getByRole('button', { name: 'Auto-crop' }).click();
      const width = async () =>
        (await dialog.getByTestId('crop-box').boundingBox())!.width /
        (await dialog.getByAltText('Photo to crop').boundingBox())!.width;
      await expect.poll(width, { timeout: 30_000 }).toBeLessThan(0.75);
      assert.ok((await width()) > 0.6);
      await dialog.getByRole('button', { name: 'Done' }).click();
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect(card(1).getByText(/Cropped/)).toBeVisible({
        timeout: 30_000,
      });

      // The model came from our own site and is used for the next photos.
      assert.ok(modelRequests.length === 1, 'fetched once');
      await expect.poll(() => mlCode.length).toBeGreaterThan(0);
      assert.deepEqual(failures, []);

      // Nothing to find: it says so and crops nothing.
      await page.reload({ waitUntil: 'networkidle' });
      const blank = (await page.evaluate(`(function () {
        var c = document.createElement('canvas');
        c.width = 800;
        c.height = 1000;
        var x = c.getContext('2d');
        x.fillStyle = '#888';
        x.fillRect(0, 0, 800, 1000);
        return c.toDataURL('image/jpeg').split(',')[1];
      })()`)) as string;
      await page.locator('input[type="file"]').setInputFiles({
        name: 'blank.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(blank, 'base64'),
      });
      await expect(page.getByText('0 of 1 cropped')).toBeVisible({
        timeout: 30_000,
      });
      // The photo itself says which one was left alone.
      await expect(
        page.getByRole('button', { name: /blank\.jpg.*not cropped/ }),
      ).toContainText('Not cropped');
      await page.getByLabel('Auto-crop new photos').uncheck();
      await page.getByRole('button', { name: 'View full screen' }).click();
      await dialog.getByRole('button', { name: 'Crop', exact: true }).click();
      await dialog.getByRole('button', { name: 'Auto-crop' }).click();
      await expect(
        dialog.getByText('Couldn’t find the edges. Drag the corners.'),
      ).toBeVisible({ timeout: 30_000 });
      assert.deepEqual(outside, []);
    } finally {
      await browser.close();
    }
  },
);

test(
  'a data-saving connection never downloads the model',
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
      await page.addInitScript(
        "Object.defineProperty(Navigator.prototype,'connection',{get:function(){return{saveData:true}}})",
      );
      await page.reload({ waitUntil: 'networkidle' });
      const requests: string[] = [];
      page.on('request', (request) => requests.push(request.url()));
      const photo = (await page.evaluate(`(function () {
        var c = document.createElement('canvas');
        c.width = 600;
        c.height = 800;
        var x = c.getContext('2d');
        x.fillStyle = '#333';
        x.fillRect(0, 0, 600, 800);
        x.fillStyle = '#fff';
        x.fillRect(100, 100, 400, 600);
        return c.toDataURL('image/jpeg').split(',')[1];
      })()`)) as string;
      await page.locator('input[type="file"]').setInputFiles({
        name: 'a.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(photo, 'base64'),
      });
      await expect(page.getByText('1 of 1 cropped')).toBeVisible({
        timeout: 30_000,
      });
      await page.waitForTimeout(1500);
      assert.ok(!requests.some((url) => url.endsWith('doccornernet_lean.bin')));
    } finally {
      await browser.close();
    }
  },
);
