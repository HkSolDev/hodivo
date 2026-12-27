// Collects public corporate job and role-preparation paths for the sitemap.
import type { CorporateList, CorporateRoleSummary } from './types';

const MAX_PAGES = 500;
const SAFE_SLUG = /^[a-z0-9-]{1,128}$/i;

const isSafeSlug = (value: unknown): value is string =>
  typeof value === 'string' && SAFE_SLUG.test(value);

async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const response = await fetchImpl(url, { next: { revalidate: 3600 } });
  if (!response.ok) return null;
  return response.json();
}

async function collectJobPaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  const slugs = new Set<string>();
  try {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      // Omit country so every listed region is included.
      const body = (await fetchJson(
        `${backendUrl}/api/corporate/jobs?page=${page}`,
        fetchImpl,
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
): Promise<string[]> {
  const slugs = new Set<string>();
  try {
    const body = (await fetchJson(
      `${backendUrl}/api/corporate/roles`,
      fetchImpl,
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
  const [jobPaths, rolePaths] = await Promise.all([
    collectJobPaths(backendUrl, fetchImpl),
    collectRolePaths(backendUrl, fetchImpl),
  ]);
  return [...jobPaths, ...rolePaths];
}
