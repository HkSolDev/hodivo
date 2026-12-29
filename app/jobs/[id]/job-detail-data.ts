import { cache } from 'react';
import { isSafeJobId } from '../../../frontend/job-id';
import type { JobDetailData } from '../../../components/jobs/job-detail-content';

type JobDetailFetchResult =
  | { status: 'ok'; job: JobDetailData }
  | { status: 'not_found' }
  | { status: 'unavailable' };

export const fetchJobDetail = cache(async function fetchJobDetail(
  id: string,
  revalidate = 3600,
): Promise<JobDetailFetchResult> {
  if (!isSafeJobId(id)) {
    return { status: 'not_found' };
  }
  const backendUrl =
    process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
  try {
    const res = await fetch(
      `${backendUrl}/api/jobs/${encodeURIComponent(id.trim())}`,
      {
        next: { revalidate },
      },
    );
    if (res.status === 404 || res.status === 400) {
      return { status: 'not_found' };
    }
    if (!res.ok) {
      return { status: 'unavailable' };
    }
    const job = (await res.json()) as JobDetailData;
    if (
      !job ||
      typeof job.id !== 'string' ||
      typeof job.postName !== 'string'
    ) {
      return { status: 'unavailable' };
    }
    return { status: 'ok', job };
  } catch {
    return { status: 'unavailable' };
  }
});
