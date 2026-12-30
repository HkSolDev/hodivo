import { cache } from 'react';
import type {
  MockTestSetSummary,
  MockTestExamCatalogueItem,
  MockTestExamPageData,
} from '../../src/lib/mock-tests';
import {
  formatMockTestSeoTitle,
  type MockTestSeoTitleInput,
} from '../../src/lib/mock-test-display';
import {
  type ExamProgress,
  type HistoryAttempt,
  type OpenAttempt,
  type OpenSetFilter,
} from '../../src/lib/mock-history';

export const MOCK_TESTS_REVALIDATE_SECONDS = 21600;
export const ALL_MOCK_TEST_SETS_TAG = 'mock-sets:all';

function backendBaseUrl(): string {
  return process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
}

export async function fetchMockTestCatalogue(): Promise<{
  exams: MockTestExamCatalogueItem[];
  unavailable?: boolean;
}> {
  try {
    const res = await fetch(`${backendBaseUrl()}/api/mock-tests`, {
      next: { revalidate: MOCK_TESTS_REVALIDATE_SECONDS },
    });
    if (!res.ok) return { exams: [], unavailable: true };
    const body = (await res.json()) as { exams?: MockTestExamCatalogueItem[] };
    if (!Array.isArray(body?.exams)) return { exams: [], unavailable: true };
    return { exams: body.exams };
  } catch {
    return { exams: [], unavailable: true };
  }
}

export function mockTestSetsTag(examKey: string) {
  return `mock-sets:${examKey}`;
}

export async function fetchMockTestExamPage(
  examKey: string,
  revalidate = MOCK_TESTS_REVALIDATE_SECONDS,
): Promise<{
  data: MockTestExamPageData | null;
  unavailable?: boolean;
}> {
  try {
    const res = await fetch(
      `${backendBaseUrl()}/api/mock-tests/${encodeURIComponent(examKey)}`,
      {
        next: {
          revalidate,
          tags: [ALL_MOCK_TEST_SETS_TAG, mockTestSetsTag(examKey)],
        },
      },
    );
    if (res.status === 404) return { data: null };
    if (!res.ok) return { data: null, unavailable: true };
    const data = (await res.json()) as MockTestExamPageData;
    return { data };
  } catch {
    return { data: null, unavailable: true };
  }
}

export const fetchMockTestSet = cache(async function (
  examKey: string,
  setSlug: string,
): Promise<{
  set: MockTestSetSummary | null;
  unavailable?: boolean;
}> {
  try {
    const res = await fetch(
      `${backendBaseUrl()}/api/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}`,
      {
        next: {
          revalidate: 60,
          tags: [ALL_MOCK_TEST_SETS_TAG, mockTestSetsTag(examKey)],
        },
      },
    );
    if (res.status === 404) return { set: null };
    if (!res.ok) return { set: null, unavailable: true };
    const set = (await res.json()) as MockTestSetSummary;
    return { set };
  } catch {
    return { set: null, unavailable: true };
  }
});

export async function fetchMistakeCount(
  examKey: string,
  cookie: string,
): Promise<number | 'signed-out' | 'unavailable'> {
  try {
    const res = await fetch(
      `${backendBaseUrl()}/api/mock-tests/${encodeURIComponent(examKey)}/mistakes/count`,
      {
        headers: { cookie },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      },
    );
    if (res.status === 401) return 'signed-out';
    if (!res.ok) return 'unavailable';
    const { count } = (await res.json()) as { count?: unknown };
    return typeof count === 'number' ? count : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

async function fetchPrivate(path: string, cookie: string): Promise<Response> {
  return fetch(`${backendBaseUrl()}${path}`, {
    headers: { cookie },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
}

export async function fetchMockTestHistory(
  cookie: string,
  open?: OpenSetFilter,
): Promise<
  | {
      attempts: HistoryAttempt[] | null;
      progress: ExamProgress[];
    }
  | 'signed-out'
> {
  try {
    const query = open ? `?${new URLSearchParams({ ...open })}` : '';
    const res = await fetchPrivate(`/api/mock-tests/attempts${query}`, cookie);
    if (res.status === 401) return 'signed-out';
    if (res.ok) {
      const data = (await res.json()) as {
        attempts?: unknown;
        progress?: unknown;
      };
      return {
        attempts: Array.isArray(data.attempts) ? data.attempts : null,
        progress: Array.isArray(data.progress) ? data.progress : [],
      };
    }
  } catch {
    // A transport failure shows the same unavailable state as a backend one.
  }
  return { attempts: null, progress: [] };
}

/** The signed-in student's unfinished attempt at this set, if there is one. */
export async function fetchOpenAttempt(
  examKey: string,
  setSlug: string,
  cookie: string,
): Promise<OpenAttempt | null> {
  const history = await fetchMockTestHistory(cookie, { examKey, setSlug });
  // Newest first, so this is the attempt last worked on.
  const open = history === 'signed-out' ? null : history.attempts?.[0];
  if (!open) return null;
  try {
    const res = await fetchPrivate(
      `/api/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}/attempt?attemptId=${encodeURIComponent(open.id)}`,
      cookie,
    );
    if (res.ok) {
      const { deadlineAtMs, serverNowMs } = (await res.json()) as {
        deadlineAtMs?: unknown;
        serverNowMs?: unknown;
      };
      if (typeof deadlineAtMs === 'number' && typeof serverNowMs === 'number')
        return { id: open.id, msLeft: deadlineAtMs - serverNowMs };
    }
  } catch {
    // Without the clock the student can still resume.
  }
  return { id: open.id, msLeft: null };
}

export async function proxyMockTestBackendRequest(
  request: Request,
  path: string,
): Promise<Response> {
  const target = `${backendBaseUrl()}${path}`;
  const headers = new Headers();
  const cookie = request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);

  const init: RequestInit = {
    method: request.method,
    headers,
    cache: 'no-store',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.text();
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, init);
  } catch {
    return Response.json(
      { error: 'Mock test service is temporarily unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const outHeaders = new Headers({ 'Cache-Control': 'no-store' });
  const upstreamType = upstream.headers.get('content-type');
  if (upstreamType) outHeaders.set('content-type', upstreamType);
  const setCookie = upstream.headers.get('set-cookie');
  if (setCookie) outHeaders.set('set-cookie', setCookie);

  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: outHeaders,
  });
}

export function mockTestSetSeoTitle(set: MockTestSeoTitleInput): string {
  return formatMockTestSeoTitle(set);
}
