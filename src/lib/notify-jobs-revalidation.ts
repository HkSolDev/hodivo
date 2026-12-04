const SAFE_PAPER_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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
  if (
    examKey !== undefined &&
    (examKey !== examKey.trim() ||
      examKey.length > 128 ||
      !SAFE_PAPER_SEGMENT_RE.test(examKey))
  ) {
    return null;
  }
  if (
    paperSlug !== undefined &&
    (examKey === undefined ||
      paperSlug !== paperSlug.trim() ||
      paperSlug.length > 200 ||
      !SAFE_PAPER_SEGMENT_RE.test(paperSlug))
  ) {
    return null;
  }

  const paths = ['/papers'];
  if (examKey) paths.push(`/papers/${examKey}`);
  if (examKey && paperSlug) paths.push(`/papers/${examKey}/${paperSlug}`);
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
  return postRevalidation(
    env,
    (endpoint) => {
      if (jobId !== undefined) endpoint.searchParams.set('jobId', jobId);
    },
    // Bulk refresh also waits for three list fetches.
    jobId === undefined ? 15_000 : 3_000,
    'jobs',
  );
}

export async function notifyPapersRevalidated(
  env: NodeJS.ProcessEnv = process.env,
  options?: { examKey?: string; slug?: string },
): Promise<boolean> {
  return postRevalidation(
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
}
