import type {
  ClientMockTestSet,
  MockTestExamCatalogueItem,
  MockTestExamPageData,
} from '../../src/lib/mock-tests';
import { formatMockTestSeoTitle } from '../../src/lib/mock-test-display';

export const MOCK_TESTS_REVALIDATE_SECONDS = 21600;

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

export async function fetchMockTestExamPage(examKey: string): Promise<{
  data: MockTestExamPageData | null;
  unavailable?: boolean;
}> {
  try {
    const res = await fetch(
      `${backendBaseUrl()}/api/mock-tests/${encodeURIComponent(examKey)}`,
      { next: { revalidate: MOCK_TESTS_REVALIDATE_SECONDS } },
    );
    if (res.status === 404) return { data: null };
    if (!res.ok) return { data: null, unavailable: true };
    const data = (await res.json()) as MockTestExamPageData;
    return { data };
  } catch {
    return { data: null, unavailable: true };
  }
}

export async function fetchMockTestSet(
  examKey: string,
  setSlug: string,
): Promise<{
  set: ClientMockTestSet | null;
  unavailable?: boolean;
}> {
  try {
    const res = await fetch(
      `${backendBaseUrl()}/api/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}`,
      { cache: 'no-store' },
    );
    if (res.status === 404) return { set: null };
    if (!res.ok) return { set: null, unavailable: true };
    const set = (await res.json()) as ClientMockTestSet;
    return { set };
  } catch {
    return { set: null, unavailable: true };
  }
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
      { status: 503 },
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

export function mockTestSetSeoTitle(set: ClientMockTestSet): string {
  return formatMockTestSeoTitle(set);
}
