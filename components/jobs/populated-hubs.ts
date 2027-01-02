import { indiaDateKey } from '@/frontend/india-date';
import { jobSearchParams } from '@/frontend/public-job-filters';
import { hubListFilters, JOB_HUBS, type JobHub } from './job-hubs';

const BATCH = 10;

// The hubs that show a job, for the sitemap and the /jobs directory. The API has
// no bulk count, so it asks per hub; both share the hour-long cache entries.
export async function populatedHubs(
  backendUrl: string,
  {
    fetchImpl = fetch,
    now,
    keepFailed = false,
  }: { fetchImpl?: typeof fetch; now?: Date; keepFailed?: boolean } = {},
): Promise<JobHub[]> {
  async function hasJobs(hub: JobHub): Promise<boolean> {
    try {
      // istDate only rolls the cached count over at midnight in India.
      const response = await fetchImpl(
        `${backendUrl}/api/jobs?${jobSearchParams(hubListFilters(hub))}&pageSize=1&istDate=${indiaDateKey(now)}`,
        { next: { revalidate: 3600 } },
      );
      if (!response.ok) throw new Error(`Job count ${response.status}`);
      const { pagination } = (await response.json()) as {
        pagination?: { totalItems?: unknown };
      };
      const total = pagination?.totalItems;
      if (!Number.isInteger(total)) throw new Error('Invalid job count.');
      return (total as number) > 0;
    } catch (error) {
      // For a page, a failed count says nothing about the hub: keep its link.
      if (keepFailed) return true;
      throw error;
    }
  }

  const populated: JobHub[] = [];
  for (let start = 0; start < JOB_HUBS.length; start += BATCH) {
    const batch = JOB_HUBS.slice(start, start + BATCH);
    const found = await Promise.all(batch.map(hasJobs));
    populated.push(...batch.filter((_, index) => found[index]));
  }
  return populated;
}
