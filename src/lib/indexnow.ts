/**
 * Direct IndexNow submission client (https://www.indexnow.org/documentation).
 *
 * Submits changed public canonical URLs to https://api.indexnow.org/indexnow
 * using a key hosted at https://hodivo.app/indexnow-key.txt.
 *
 * Guarantees:
 * - Production canonical host allowlist (never submits localhost/preview/external URLs).
 * - Filters out private/non-indexable paths before dispatch.
 * - Deduplicates and batches URLs cleanly.
 * - Handles 429 Retry-After and transient 5xx with bounded exponential backoff.
 * - Distinguishes submission acceptance (200/202) from indexing confirmation.
 */

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const DEFAULT_INDEXNOW_HOST = 'hodivo.app';
export const DEFAULT_INDEXNOW_ORIGIN = 'https://hodivo.app';
export const INDEXNOW_KEY_PATH = '/indexnow-key.txt';

const INDEXNOW_KEY_RE = /^[A-Za-z0-9-]{8,128}$/;
const MAX_BATCH_SIZE = 10_000;
const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_ATTEMPTS = 3;

const PRIVATE_PATH_PREFIXES = [
  '/profile',
  '/saved',
  '/corporate/saved',
  '/results',
  '/sign-in',
  '/auth/',
  '/admin/',
  '/api/',
  '/internal/',
  '/typing/progress',
  '/mock-tests/timed-demo',
] as const;

// Set pages and everything under an exam's sets need sign-in.
const MOCK_TEST_SIGNED_IN_RE = /^\/mock-tests\/[^/]+\/[^/]+/;

export interface IndexNowSubmitResult {
  readonly status: 'accepted' | 'skipped' | 'failed';
  readonly reason?: string;
  readonly submittedCount: number;
  readonly rejectedCount: number;
  readonly httpStatus?: number;
}

export interface IndexNowOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly fetchImpl?: typeof fetch;
  readonly sleepImpl?: (ms: number) => Promise<void>;
  readonly timeoutMs?: number;
}

export function isIndexNowEligiblePath(pathname: string): boolean {
  if (!pathname.startsWith('/')) return false;
  for (const prefix of PRIVATE_PATH_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(prefix)) {
      return false;
    }
  }
  if (MOCK_TEST_SIGNED_IN_RE.test(pathname)) {
    return false;
  }
  return true;
}

export function normalizeIndexNowUrls(
  inputs: readonly string[],
  origin = DEFAULT_INDEXNOW_ORIGIN,
): { accepted: string[]; rejected: string[] } {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.hostname !== DEFAULT_INDEXNOW_HOST) {
    return { accepted: [], rejected: [...inputs] };
  }

  const seen = new Set<string>();
  const accepted: string[] = [];
  const rejected: string[] = [];

  for (const raw of inputs) {
    const trimmed = raw.trim();
    if (!trimmed) {
      rejected.push(raw);
      continue;
    }
    let parsed: URL;
    try {
      parsed = trimmed.startsWith('/')
        ? new URL(trimmed, base)
        : new URL(trimmed);
    } catch {
      rejected.push(raw);
      continue;
    }

    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== DEFAULT_INDEXNOW_HOST ||
      !isIndexNowEligiblePath(parsed.pathname)
    ) {
      rejected.push(raw);
      continue;
    }

    parsed.hash = '';
    const canonical = parsed.href;
    if (!seen.has(canonical)) {
      seen.add(canonical);
      accepted.push(canonical);
    }
  }

  return { accepted, rejected };
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 30_000);
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), 30_000);
  }
  return null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function submitIndexNowUrls(
  urlsOrPaths: readonly string[],
  options: IndexNowOptions = {},
): Promise<IndexNowSubmitResult> {
  const env = options.env ?? process.env;
  const enabledFlag = env.INDEXNOW_ENABLED?.trim().toLowerCase();
  if (enabledFlag === 'false' || enabledFlag === '0') {
    return {
      status: 'skipped',
      reason: 'disabled_by_flag',
      submittedCount: 0,
      rejectedCount: 0,
    };
  }

  if (env.NODE_ENV && env.NODE_ENV !== 'production') {
    return {
      status: 'skipped',
      reason: 'non_production_env',
      submittedCount: 0,
      rejectedCount: 0,
    };
  }

  const key = env.INDEXNOW_KEY?.trim();
  if (!key || !INDEXNOW_KEY_RE.test(key)) {
    return {
      status: 'skipped',
      reason: 'missing_or_invalid_key',
      submittedCount: 0,
      rejectedCount: 0,
    };
  }

  const origin = env.SITE_URL?.trim() || DEFAULT_INDEXNOW_ORIGIN;
  const { accepted, rejected } = normalizeIndexNowUrls(urlsOrPaths, origin);
  if (accepted.length === 0) {
    return {
      status: 'skipped',
      reason: 'no_eligible_urls',
      submittedCount: 0,
      rejectedCount: rejected.length,
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const keyLocation = new URL(INDEXNOW_KEY_PATH, DEFAULT_INDEXNOW_ORIGIN).href;

  let submittedCount = 0;
  let lastHttpStatus: number | undefined;

  for (let offset = 0; offset < accepted.length; offset += MAX_BATCH_SIZE) {
    const batch = accepted.slice(offset, offset + MAX_BATCH_SIZE);
    let batchAccepted = false;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchImpl(INDEXNOW_ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({
            host: DEFAULT_INDEXNOW_HOST,
            key,
            keyLocation,
            urlList: batch,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        lastHttpStatus = response.status;

        if (response.status === 200 || response.status === 202) {
          submittedCount += batch.length;
          batchAccepted = true;
          break;
        }

        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable || attempt === MAX_ATTEMPTS) {
          return {
            status: 'failed',
            reason: `http_${response.status}`,
            submittedCount,
            rejectedCount: rejected.length,
            httpStatus: response.status,
          };
        }

        const retryAfterMs =
          parseRetryAfterMs(response.headers.get('retry-after')) ??
          Math.min(1000 * 2 ** (attempt - 1), 8_000);
        await sleepImpl(retryAfterMs);
      } catch {
        if (attempt === MAX_ATTEMPTS) {
          return {
            status: 'failed',
            reason: 'network_or_timeout',
            submittedCount,
            rejectedCount: rejected.length,
            httpStatus: lastHttpStatus,
          };
        }
        await sleepImpl(Math.min(1000 * 2 ** (attempt - 1), 8_000));
      }
    }

    if (!batchAccepted) {
      return {
        status: 'failed',
        reason: 'batch_not_accepted',
        submittedCount,
        rejectedCount: rejected.length,
        httpStatus: lastHttpStatus,
      };
    }
  }

  return {
    status: 'accepted',
    submittedCount,
    rejectedCount: rejected.length,
    httpStatus: lastHttpStatus,
  };
}
