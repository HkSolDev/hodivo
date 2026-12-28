// Published government course pages for the sitemap. No preview token is sent,
// so a draft can never be listed.
import { coursePath } from './progress';
import type { GovernmentCourse } from './types';

export async function collectPrepPaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  try {
    const response = await fetchImpl(`${backendUrl}/api/prep/government`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as {
      courses?: Pick<GovernmentCourse, 'family' | 'exam' | 'branch'>[];
    };
    const paths = (body.courses ?? [])
      .map(coursePath)
      .filter((path) => /^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(path))
      .map((path) => `/prepare/government/${path}`);
    // An empty course list is not worth a search result.
    return paths.length ? ['/prepare/government', ...paths] : [];
  } catch {
    return [];
  }
}
