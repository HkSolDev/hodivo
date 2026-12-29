// Collects public corporate job and role-preparation paths for the sitemap.
import { isSafeSlug } from '../../src/lib/corporate-jobs/role-slug';
import type { CorporateList, CorporateRoleSummary } from './types';

const MAX_PAGES = 500;
const PAGE_BATCH = 5;
const FETCH_TIMEOUT_MS = 5000;
const OVERALL_TIMEOUT_MS = 10_000;

// Failures throw: a partial sitemap would pass for a complete one.
async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
  deadline: number,
): Promise<unknown> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error('Corporate sitemap deadline expired.');
  const signal = AbortSignal.timeout(Math.min(FETCH_TIMEOUT_MS, remaining));
  const response = await fetchImpl(url, {
    next: { revalidate: 3600 },
    signal,
  });
  if (!response.ok)
    throw new Error(
      `Corporate sitemap upstream failed with status ${response.status}`,
    );
  const body: unknown = await response.json();
  signal.throwIfAborted();
  return body;
}

async function collectJobPaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
  deadline: number,
  modifiedByPath: Map<string, string>,
): Promise<string[]> {
  const paths = new Set<string>();
  let totalPages = 1;
  // A few pages at once, so a big catalogue still fits inside the deadline.
  for (let first = 1; first <= totalPages;) {
    const size = first === 1 ? 1 : Math.min(PAGE_BATCH, totalPages - first + 1);
    const bodies = (await Promise.all(
      Array.from({ length: size }, (_, i) =>
        // Omit country so every listed region is included.
        fetchJson(
          `${backendUrl}/api/corporate/jobs?page=${first + i}`,
          fetchImpl,
          deadline,
        ),
      ),
    )) as CorporateList[];
    for (const body of bodies) {
      if (!Array.isArray(body?.data))
        throw new Error('Invalid corporate jobs page.');
      if (first === 1) {
        const pages = body.pagination?.totalPages;
        if (!Number.isInteger(pages) || pages < 0)
          throw new Error('Invalid corporate pagination.');
        totalPages = Math.min(MAX_PAGES, pages);
      }
      // Each city has its own page; some are kept out of search.
      for (const card of body.data) {
        if (!Array.isArray(card?.places)) continue;
        for (const place of card.places) {
          if (!isSafeSlug(place?.slug) || (place.indexable ?? true) !== true)
            continue;
          const path = `/corporate/jobs/${place.slug}`;
          paths.add(path);
          // The card's own date is its newest city's, so use this city's.
          if (place.publishedAt) modifiedByPath.set(path, place.publishedAt);
        }
      }
    }
    first += size;
  }
  return paths.size ? ['/corporate/jobs', ...paths] : [];
}

async function collectRolePaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
  deadline: number,
): Promise<string[]> {
  const slugs = new Set<string>();
  const body = (await fetchJson(
    `${backendUrl}/api/corporate/roles`,
    fetchImpl,
    deadline,
  )) as { roles: CorporateRoleSummary[] };
  if (!Array.isArray(body.roles)) throw new Error('Invalid corporate roles.');
  for (const role of body.roles) {
    if (isSafeSlug(role?.slug)) slugs.add(role.slug);
  }
  const paths = [...slugs].map((slug) => `/corporate/prepare/${slug}`);
  if (paths.length > 0) paths.unshift('/corporate/prepare');
  return paths;
}

export async function collectCorporatePaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
  modifiedByPath: Map<string, string>,
): Promise<string[]> {
  const deadline = Date.now() + OVERALL_TIMEOUT_MS;
  const [jobPaths, rolePaths] = await Promise.all([
    collectJobPaths(backendUrl, fetchImpl, deadline, modifiedByPath),
    collectRolePaths(backendUrl, fetchImpl, deadline),
  ]);
  return [...jobPaths, ...rolePaths];
}
