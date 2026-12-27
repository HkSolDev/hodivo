// Collects public corporate job and role-preparation paths for the sitemap.
import { isSafeSlug } from '../../src/lib/corporate-jobs/role-slug';
import type { CorporateList, CorporateRoleSummary } from './types';

const MAX_PAGES = 500;
const FETCH_TIMEOUT_MS = 5000;
const OVERALL_TIMEOUT_MS = 10_000;

async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
  deadline: number,
): Promise<unknown> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return null;
  const response = await fetchImpl(url, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(Math.min(FETCH_TIMEOUT_MS, remaining)),
  });
  if (!response.ok) return null;
  return response.json();
}

async function collectJobPaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
  deadline: number,
): Promise<string[]> {
  const slugs = new Set<string>();
  try {
    for (let page = 1; page <= MAX_PAGES && Date.now() < deadline; page += 1) {
      // Omit country so every listed region is included.
      const body = (await fetchJson(
        `${backendUrl}/api/corporate/jobs?page=${page}`,
        fetchImpl,
        deadline,
      )) as Partial<CorporateList> | null;
      if (!body || !Array.isArray(body.data) || body.data.length === 0) break;
      // Each city has its own page; some are kept out of search.
      for (const place of body.data.flatMap((card) => card?.places ?? [])) {
        if (place?.indexable !== false && isSafeSlug(place?.slug)) {
          slugs.add(place.slug);
        }
      }
      const totalPages = Number(body.pagination?.totalPages) || 0;
      if (page >= totalPages) break;
    }
  } catch {
    // Corporate API may not be deployed yet; keep the rest of the sitemap healthy.
  }
  const paths = [...slugs].map((slug) => `/corporate/jobs/${slug}`);
  if (paths.length > 0) paths.unshift('/corporate/jobs');
  return paths;
}

async function collectRolePaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
  deadline: number,
): Promise<string[]> {
  const slugs = new Set<string>();
  try {
    const body = (await fetchJson(
      `${backendUrl}/api/corporate/roles`,
      fetchImpl,
      deadline,
    )) as { roles?: CorporateRoleSummary[] } | null;
    if (body && Array.isArray(body.roles)) {
      for (const role of body.roles) {
        if (role && typeof role === 'object' && isSafeSlug(role.slug)) {
          slugs.add(role.slug);
        }
      }
    }
  } catch {
    // Corporate API may not be deployed yet; keep the rest of the sitemap healthy.
  }
  const paths = [...slugs].map((slug) => `/corporate/prepare/${slug}`);
  if (paths.length > 0) paths.unshift('/corporate/prepare');
  return paths;
}

export async function collectCorporatePaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  const deadline = Date.now() + OVERALL_TIMEOUT_MS;
  const [jobPaths, rolePaths] = await Promise.all([
    collectJobPaths(backendUrl, fetchImpl, deadline),
    collectRolePaths(backendUrl, fetchImpl, deadline),
  ]);
  return [...jobPaths, ...rolePaths];
}
