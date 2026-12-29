// Who may be sent a paper PDF, and how often. Server only: the PDF routes call
// this before fetching anything.
import { createRateLimiter } from '../../src/lib/rate-limit';
import { visitorIp } from '../../src/lib/visitor-ip';

// The viewer reads one paper as many small ranges (a 10 MB file is about 160),
// so ranges get a far higher allowance than requests for a whole file.
const WHOLE_FILES_PER_MINUTE = 30;
const RANGES_PER_MINUTE = 600;
// Anything bigger counts as a whole file, so "bytes=1-" is not a way around.
const LARGEST_RANGE_BYTES = 2 * 1024 * 1024;
// One sign-in check serves the ranges that follow it.
const SESSION_CACHE_MS = 60_000;
const MAX_CACHED_SESSIONS = 5_000;

const consume = createRateLimiter();
const signedInUntil = new Map<string, number>();

function refuse(status: number, message: string, retryAfter?: number) {
  return new Response(message, {
    status,
    headers: {
      'cache-control': 'no-store',
      ...(retryAfter ? { 'retry-after': String(retryAfter) } : {}),
    },
  });
}

async function isSignedIn(request: Request): Promise<boolean> {
  const cookie = request.headers.get('cookie');
  if (!cookie) return false;
  if ((signedInUntil.get(cookie) ?? 0) > Date.now()) return true;
  const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
  const visitor = request.headers.get('cf-connecting-ip');
  const response = await fetch(`${backend}/api/auth/get-session`, {
    headers: {
      cookie,
      // So the API limits this visitor, not the frontend as a whole.
      ...(visitor ? { 'cf-connecting-ip': visitor } : {}),
    },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  // The API answers 401 when there is no session.
  if (response.status === 401) return false;
  if (!response.ok) throw new Error('Sign-in check failed');
  const body = (await response.json()) as { user?: unknown } | null;
  if (!body?.user) return false;
  if (signedInUntil.size >= MAX_CACHED_SESSIONS) signedInUntil.clear();
  signedInUntil.set(cookie, Date.now() + SESSION_CACHE_MS);
  return true;
}

function isSmallRange(range: string | null) {
  const match = /^bytes=(\d+)-(\d+)$/.exec(range?.trim() ?? '');
  return !!match && Number(match[2]) - Number(match[1]) < LARGEST_RANGE_BYTES;
}

/** Returns the refusal to send, or null when the PDF may be served. */
export async function refusePaperPdf(
  request: Request,
  { open }: { open: boolean },
): Promise<Response | null> {
  // The viewer fetches the file; opening its address as a page would hand the
  // reader the browser's own save button.
  if (request.headers.get('sec-fetch-dest') === 'document')
    return refuse(403, 'Open this paper on Hodivo.');

  const range = request.headers.get('range');
  const whole = !isSmallRange(range);
  const visitor = visitorIp({
    headers: {
      'cf-connecting-ip': request.headers.get('cf-connecting-ip') ?? undefined,
    },
    ip: 'unknown',
  });
  const limit = consume(
    `${whole ? 'file' : 'range'}:${visitor}`,
    whole ? WHOLE_FILES_PER_MINUTE : RANGES_PER_MINUTE,
  );
  if (!limit.allowed)
    return refuse(429, 'Too many requests.', limit.retryAfter);

  if (open) return null;
  try {
    return (await isSignedIn(request))
      ? null
      : refuse(401, 'Sign in to read this paper.');
  } catch {
    return refuse(503, 'Sign-in could not be checked. Try again shortly.');
  }
}
