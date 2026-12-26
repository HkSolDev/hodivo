import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { allocateFreePort } from './e2e-env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

export interface NextServerOptions {
  backendUrl: string;
  siteUrl?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export interface NextServerHandle {
  url: string;
  port: number;
  getStdout: () => string;
  getStderr: () => string;
  close: () => Promise<void>;
}

/**
 * Spawns `next start` against a built `.next` directory on an ephemeral localhost
 * port, pointing `BACKEND_INTERNAL_URL` to the test backend server.
 */
export async function startNextServer(
  opts: NextServerOptions,
): Promise<NextServerHandle> {
  const buildIdPath = path.join(REPO_ROOT, '.next', 'BUILD_ID');
  if (!existsSync(buildIdPath)) {
    throw new Error(
      'Missing .next/BUILD_ID. Run `pnpm build:web && pnpm next:build` before starting Next.js E2E tests.',
    );
  }

  const port = await allocateFreePort();
  const nextBin = path.join(REPO_ROOT, 'node_modules/next/dist/bin/next');

  const child = spawn(
    process.execPath,
    [nextBin, 'start', '-p', String(port), '-H', '127.0.0.1'],
    {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        DOTENV_CONFIG_PATH: '/dev/null',
        APTUS_JOBS_CACHE_SECONDS: '0',
        BACKEND_INTERNAL_URL: opts.backendUrl,
        SITE_URL: opts.siteUrl ?? 'https://hodivo.app',
        ...opts.env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk: Buffer | string) => {
    stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  });

  let exited = false;
  let exitCode: number | null = null;
  let exitSignal: NodeJS.Signals | null = null;
  child.once('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  });

  const origin = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + (opts.timeoutMs ?? 20_000);
  let ready = false;

  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(
        `Next.js server exited early (code=${exitCode}, signal=${exitSignal}).\nstdout:\n${stdout}\nstderr:\n${stderr}`,
      );
    }
    try {
      const response = await fetch(origin, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.status < 500) {
        ready = true;
        break;
      }
    } catch {
      // Wait for Next.js HTTP server readiness.
    }
    await delay(100);
  }

  if (!ready) {
    child.kill('SIGKILL');
    throw new Error(
      `Next.js server did not become ready at ${origin}.\nstdout:\n${stdout}\nstderr:\n${stderr}`,
    );
  }

  return {
    url: origin,
    port,
    getStdout: () => stdout,
    getStderr: () => stderr,
    async close() {
      if (exited) return;
      const exitPromise = once(child, 'exit');
      child.kill('SIGTERM');
      const winner = await Promise.race([
        exitPromise.then(() => 'exited' as const),
        delay(5_000).then(() => 'timeout' as const),
      ]);
      if (winner === 'timeout' && !exited) {
        child.kill('SIGKILL');
        await exitPromise.catch(() => {});
      }
    },
  };
}

export interface TestBrowserHandle {
  browser: Browser;
  executablePath: string;
  close: () => Promise<void>;
}

export function resolveTestBrowserPath(): string {
  const fromEnv = process.env.APTUS_TEST_BROWSER?.trim();
  if (fromEnv) {
    if (!existsSync(fromEnv)) {
      throw new Error(
        `APTUS_TEST_BROWSER points to missing executable: ${fromEnv}`,
      );
    }
    return fromEnv;
  }

  const bundled = chromium.executablePath();
  if (bundled && existsSync(bundled)) {
    return bundled;
  }

  const macChrome =
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(macChrome)) {
    return macChrome;
  }

  throw new Error(
    'No Chrome/Chromium binary found. Install Google Chrome, run `npx playwright install chromium`, or set APTUS_TEST_BROWSER.',
  );
}

/**
 * Launches Playwright Chromium using APTUS_TEST_BROWSER -> bundled Playwright ->
 * macOS Google Chrome fallback.
 */
export async function launchTestBrowser(
  options: { headless?: boolean } = {},
): Promise<TestBrowserHandle> {
  const executablePath = resolveTestBrowserPath();
  const browser = await chromium.launch({
    executablePath,
    headless: options.headless ?? true,
  });
  return {
    browser,
    executablePath,
    close: () => browser.close(),
  };
}

export interface CanvasRenderStats {
  width: number;
  height: number;
  nonBlankPixels: number;
  distinctChannels: number;
  dataUrlLength: number;
}

/**
 * Verifies a rendered `<canvas>` element exists, is visible, has positive dimensions,
 * and contains non-blank pixel variance (not all-white / all-transparent).
 */
export async function assertCanvasRendered(
  page: Page,
  selector = 'canvas',
  timeoutMs = 15_000,
): Promise<CanvasRenderStats> {
  const deadline = Date.now() + timeoutMs;
  const canvas = page.locator(selector).first();
  await canvas.waitFor({ state: 'visible', timeout: timeoutMs });

  const readStats = () =>
    canvas.evaluate((element): CanvasRenderStats => {
      if (!(element instanceof HTMLCanvasElement)) {
        throw new Error('Matched element is not an HTMLCanvasElement.');
      }
      const width = element.width;
      const height = element.height;
      if (width <= 0 || height <= 0) {
        return {
          width,
          height,
          nonBlankPixels: 0,
          distinctChannels: 0,
          dataUrlLength: 0,
        };
      }

      const ctx = element.getContext('2d');
      if (!ctx) {
        throw new Error('Could not obtain 2D context from canvas.');
      }

      const imageData = ctx.getImageData(0, 0, width, height);
      const data = imageData.data;
      let nonBlankPixels = 0;
      const sampledColors = new Set<string>();
      const stride = Math.max(1, Math.floor((width * height) / 4096));

      for (let pixel = 0; pixel < width * height; pixel += stride) {
        const idx = pixel * 4;
        const r = data[idx] ?? 0;
        const g = data[idx + 1] ?? 0;
        const b = data[idx + 2] ?? 0;
        const a = data[idx + 3] ?? 0;
        if (a > 0 && (r < 250 || g < 250 || b < 250)) {
          nonBlankPixels += 1;
        }
        if (sampledColors.size < 32) {
          sampledColors.add(`${r},${g},${b},${a}`);
        }
      }

      const dataUrl = element.toDataURL('image/png');
      return {
        width,
        height,
        nonBlankPixels,
        distinctChannels: sampledColors.size,
        dataUrlLength: dataUrl.length,
      };
    });

  let stats = await readStats();
  while (stats.nonBlankPixels === 0 && stats.distinctChannels <= 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;
    await delay(Math.min(50, remainingMs));
    stats = await readStats();
  }

  assert.ok(
    stats.width > 0 && stats.height > 0,
    `Expected canvas dimensions > 0, got ${stats.width}x${stats.height}`,
  );
  assert.ok(
    stats.dataUrlLength > 100,
    `Expected non-empty canvas PNG data URL, got length ${stats.dataUrlLength}`,
  );
  assert.ok(
    stats.nonBlankPixels > 0 || stats.distinctChannels > 1,
    `Expected rendered non-blank canvas pixels, got nonBlankPixels=${stats.nonBlankPixels}, distinctChannels=${stats.distinctChannels}`,
  );

  return stats;
}
