// Collects public corporate job and role-preparation paths for the sitemap.
import { isSafeSlug } from '../../src/lib/corporate-jobs/role-slug';
import type { CorporateList, CorporateRoleSummary } from './types';

const MAX_PAGES = 500;
const PAGE_BATCH = 5;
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
    let totalPages = 1;
    // A few pages at once, so a big catalogue still fits inside the deadline.
    for (let first = 1; first <= totalPages;) {
      const size =
        first === 1 ? 1 : Math.min(PAGE_BATCH, totalPages - first + 1);
      const bodies = (await Promise.all(
        Array.from({ length: size }, (_, i) =>
          // Omit country so every listed region is included.
          fetchJson(
            `${backendUrl}/api/corporate/jobs?page=${first + i}`,
            fetchImpl,
            deadline,
          ),
        ),
      )) as (Partial<CorporateList> | null)[];
      for (const body of bodies) {
        const cards = Array.isArray(body?.data) ? body.data : [];
        // Each city has its own page; some are kept out of search.
        for (const place of cards.flatMap((card) => card?.places ?? [])) {
          if (place?.indexable !== false && isSafeSlug(place?.slug)) {
            slugs.add(place.slug);
          }
        }
      }
      if (bodies.some((body) => !body?.data?.length)) break;
      totalPages = Math.min(
        MAX_PAGES,
        Number(bodies[0]?.pagination?.totalPages) || 0,
      );
      first += size;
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
