import type {
  ClientMockTestSet,
  MockTestExamCatalogueItem,
  MockTestExamPageData,
} from '../../src/lib/mock-tests';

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
  const stored = set.seoTitle?.trim();
  if (stored) return stored;

  const base = set.title
    .replace(/\s*\(\d+\s+(?:questions?|MCQs?|derived questions?)\)\s*$/i, '')
    .replace(/\s*·\s*\d+-question practice set\s*$/i, '')
    .replace(/\s*·\s*/g, ' ')
    .replace(
      /,\s*\d{1,2}:\d{2}\s*(?:AM|PM)\s*[–-]\s*\d{1,2}:\d{2}\s*(?:AM|PM)/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();

  const examStem = set.examName
    .split(/\s+/)
    .slice(0, 2)
    .join(' ')
    .toLowerCase();
  const hasExamName =
    base.toLowerCase().includes(set.examName.toLowerCase()) ||
    (examStem.length >= 4 && base.toLowerCase().includes(examStem));
  const suffix = `(${set.questionCount} Qs)`;
  const prefix = hasExamName ? base : `${set.examName} ${base}`;
  const full = `${prefix} Free Mock Test ${suffix}`;
  if (full.length <= 60) return full;

  const compact = `${prefix} Mock Test ${suffix}`;
  if (compact.length <= 60) return compact;

  const withoutDate = prefix
    .replace(/\s+\d{1,2}\s+[A-Za-z]{3}\s+20\d{2}(?:\s+Shift\s+\d+)?/i, '')
    .trim();
  const finalTitle = `${withoutDate} Mock Test ${suffix}`;
  if (finalTitle.length <= 60) return finalTitle;

  const budget = Math.max(12, 60 - ` Mock Test ${suffix}`.length);
  const trimmedPrefix = withoutDate
    .slice(0, budget)
    .replace(/\s+\S*$/, '')
    .trimEnd();
  return `${trimmedPrefix || withoutDate.slice(0, budget)} Mock Test ${suffix}`;
}
