import { examUpdateRedirects } from './exam-update-redirects.js';
import { submitIndexNowUrls } from './indexnow.js';

const SAFE_PAPER_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isValidSlugSegment(
  value: string | undefined,
  maxLength: number,
): boolean {
  return (
    value !== undefined &&
    value === value.trim() &&
    value.length <= maxLength &&
    SAFE_PAPER_SEGMENT_RE.test(value)
  );
}

export function parsePaperRevalidationQuery(
  params: URLSearchParams,
): string[] | null {
  const scopes = params.getAll('scope');
  const examKeys = params.getAll('examKey');
  const paperSlugs = params.getAll('paperSlug');
  if (
    scopes.length !== 1 ||
    scopes[0] !== 'papers' ||
    examKeys.length > 1 ||
    paperSlugs.length > 1 ||
    params.size !== scopes.length + examKeys.length + paperSlugs.length
  ) {
    return null;
  }

  const examKey = examKeys[0];
  const paperSlug = paperSlugs[0];
  if (examKey !== undefined && !isValidSlugSegment(examKey, 128)) {
    return null;
  }
  if (
    paperSlug !== undefined &&
    (examKey === undefined || !isValidSlugSegment(paperSlug, 200))
  ) {
    return null;
  }

  const paths = ['/papers'];
  if (examKey) paths.push(`/papers/${examKey}`);
  if (examKey && paperSlug) paths.push(`/papers/${examKey}/${paperSlug}`);
  paths.push('/sitemap.xml');
  return paths;
}

export function parseMockTestRevalidationQuery(
  params: URLSearchParams,
): string[] | null {
  const scopes = params.getAll('scope');
  const examKeys = params.getAll('examKey');
  const setSlugs = params.getAll('setSlug');
  if (
    scopes.length !== 1 ||
    scopes[0] !== 'mock-tests' ||
    examKeys.length > 1 ||
    setSlugs.length > 1 ||
    params.size !== scopes.length + examKeys.length + setSlugs.length
  ) {
    return null;
  }

  const examKey = examKeys[0];
  const setSlug = setSlugs[0];
  if (examKey !== undefined && !isValidSlugSegment(examKey, 128)) {
    return null;
  }
  if (
    setSlug !== undefined &&
    (examKey === undefined || !isValidSlugSegment(setSlug, 200))
  ) {
    return null;
  }

  const paths = ['/mock-tests'];
  if (examKey) paths.push(`/mock-tests/${examKey}`);
  if (examKey && setSlug) paths.push(`/mock-tests/${examKey}/${setSlug}`);
  paths.push('/sitemap.xml');
  return paths;
}

export function parseExamUpdateRevalidationQuery(
  params: URLSearchParams,
): string[] | null {
  const scopes = params.getAll('scope');
  const slugs = params.getAll('slug');
  if (
    scopes.length !== 1 ||
    scopes[0] !== 'exam-updates' ||
    slugs.length > 1 ||
    params.size !== scopes.length + slugs.length
  ) {
    return null;
  }

  const slug = slugs[0];
  if (slug !== undefined && !isValidSlugSegment(slug, 200)) {
    return null;
  }

  const paths = ['/exam-updates'];
  if (slug) paths.push(`/exam-updates/${slug}`);
  paths.push('/sitemap.xml');
  return paths;
}

async function postRevalidation(
  env: NodeJS.ProcessEnv,
  configureUrl: (endpoint: URL) => void,
  timeoutMs: number,
  label: string,
): Promise<boolean> {
  const url = env.FRONTEND_REVALIDATE_URL;
  const token = env.INGEST_TOKEN;
  if (!url || !token) return false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const endpoint = new URL(url);
      configureUrl(endpoint);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return true;
      console.error(
        `${label} revalidation notification failed with ${response.status}`,
      );
    } catch {
      console.error(`${label} revalidation notification failed`);
    }
  }
  return false;
}

// Delivery runs after commit. Both revalidation operations can be retried.
export async function notifyJobsRevalidated(
  env: NodeJS.ProcessEnv = process.env,
  jobId?: string,
): Promise<boolean> {
  const ok = await postRevalidation(
    env,
    (endpoint) => {
      if (jobId !== undefined) endpoint.searchParams.set('jobId', jobId);
    },
    // Bulk refresh also waits for three list fetches.
    jobId === undefined ? 15_000 : 3_000,
    'jobs',
  );
  if (ok) {
    const paths = jobId ? ['/jobs', `/jobs/${jobId}`] : ['/', '/jobs'];
    await submitIndexNowUrls(paths, { env });
  }
  return ok;
}

export async function notifyPapersRevalidated(
  env: NodeJS.ProcessEnv = process.env,
  options?: { examKey?: string; slug?: string },
): Promise<boolean> {
  const ok = await postRevalidation(
    env,
    (endpoint) => {
      endpoint.searchParams.set('scope', 'papers');
      const examKey = options?.examKey?.trim();
      const slug = options?.slug?.trim();
      if (examKey) {
        endpoint.searchParams.set('examKey', examKey);
        if (slug) endpoint.searchParams.set('paperSlug', slug);
      }
    },
    3_000,
    'papers',
  );
  if (ok) {
    const paths = ['/papers'];
    const examKey = options?.examKey?.trim();
    const slug = options?.slug?.trim();
    if (examKey) paths.push(`/papers/${examKey}`);
    if (examKey && slug) paths.push(`/papers/${examKey}/${slug}`);
    await submitIndexNowUrls(paths, { env });
  }
  return ok;
}

export async function notifyMockTestsRevalidated(
  env: NodeJS.ProcessEnv = process.env,
  options?: { examKey?: string; setSlug?: string },
): Promise<boolean> {
  const ok = await postRevalidation(
    env,
    (endpoint) => {
      endpoint.searchParams.set('scope', 'mock-tests');
      const examKey = options?.examKey?.trim();
      const setSlug = options?.setSlug?.trim();
      if (examKey) {
        endpoint.searchParams.set('examKey', examKey);
        if (setSlug) endpoint.searchParams.set('setSlug', setSlug);
      }
    },
    3_000,
    'mock-tests',
  );
  if (ok) {
    const paths = ['/mock-tests'];
    const examKey = options?.examKey?.trim();
    const setSlug = options?.setSlug?.trim();
    if (examKey) paths.push(`/mock-tests/${examKey}`);
    if (examKey && setSlug) paths.push(`/mock-tests/${examKey}/${setSlug}`);
    await submitIndexNowUrls(paths, { env });
  }
  return ok;
}

export async function notifyExamUpdatesRevalidated(
  env: NodeJS.ProcessEnv = process.env,
  options?: { slug?: string },
): Promise<boolean> {
  const ok = await postRevalidation(
    env,
    (endpoint) => {
      endpoint.searchParams.set('scope', 'exam-updates');
      const slug = options?.slug?.trim();
      if (slug) {
        endpoint.searchParams.set('slug', slug);
      }
    },
    3_000,
    'exam-updates',
  );
  if (ok) {
    const paths = ['/exam-updates'];
    const slug = options?.slug?.trim();
    // A merged duplicate only redirects, so search engines are not asked to fetch it.
    if (slug && !Object.hasOwn(examUpdateRedirects, slug))
      paths.push(`/exam-updates/${slug}`);
    await submitIndexNowUrls(paths, { env });
  }
  return ok;
}

export function parseCorporateRevalidationQuery(
  params: URLSearchParams,
): string[] | null {
  const paths = params.getAll('path');
  if (
    params.getAll('scope').length !== 1 ||
    params.get('scope') !== 'corporate' ||
    params.size !== paths.length + 1 ||
    paths.length === 0 ||
    paths.length > 100 ||
    paths.some(
      (path) =>
        !/^\/corporate\/(jobs|prepare)(\/[a-z0-9-]{1,128})?$/i.test(path),
    )
  )
    return null;
  return [...new Set([...paths, '/sitemap.xml'])];
}

export async function notifyCorporateRevalidated(
  env: NodeJS.ProcessEnv,
  paths: string[],
  indexable: string[],
): Promise<boolean> {
  if (!paths.length) return true;
  const ok = await postRevalidation(
    env,
    (endpoint) => {
      endpoint.searchParams.set('scope', 'corporate');
      for (const path of paths) endpoint.searchParams.append('path', path);
    },
    3000,
    'corporate',
  );
  if (ok && indexable.length) {
    // IndexNow is best effort after replica sync and revalidation.
    await submitIndexNowUrls(indexable, { env }).catch(() => undefined);
  }
  return ok;
}
