// Published government course pages for the sitemap. No preview token is sent,
// so a draft can never be listed.
import { coursePath } from './progress';
import type { GovernmentCourse } from './types';

export async function collectPrepPaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  // A failure fails the whole sitemap, like the other sections.
  const response = await fetchImpl(`${backendUrl}/api/prep/government`, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok)
    throw new Error(`Sitemap upstream prep failed: ${response.status}`);
  const { courses } = (await response.json()) as {
    courses?: Pick<GovernmentCourse, 'family' | 'exam' | 'branch'>[];
  };
  if (!Array.isArray(courses)) throw new Error('Invalid prep courses.');
  const paths = courses
    .map(coursePath)
    .filter((path) => /^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(path))
    .map((path) => `/prepare/government/${path}`);
  // An empty course list is not worth a search result.
  return paths.length ? ['/prepare/government', ...paths] : [];
}
