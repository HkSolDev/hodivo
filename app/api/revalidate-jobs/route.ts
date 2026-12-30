import { revalidatePath, revalidateTag } from 'next/cache';
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  fetchPublicJobs,
  invalidateJobsCache,
  JOBS_CACHE_TAG,
} from '@/components/jobs/catalogue-grid';
import type { JobFilters } from '@/frontend/public-job-filters';
import { isSafeJobId } from '@/components/jobs/job-sharing';
import {
  ALL_MOCK_TEST_SETS_TAG,
  mockTestSetsTag,
} from '@/components/mock-tests/mock-test-data';
import { paperHubCacheTag } from '@/components/papers/papers-data';
import {
  parseCorporateRevalidationQuery,
  parseExamUpdateRevalidationQuery,
  parseMockTestRevalidationQuery,
  parsePaperRevalidationQuery,
} from '@/src/lib/notify-jobs-revalidation';

// Internal endpoint: after a publication commits, the API notifies this
// route with the same Bearer convention as /api/internal/ingest
// (INGEST_TOKEN).
function authorized(request: Request): boolean {
  const token = process.env.INGEST_TOKEN;
  if (!token) return false;
  const header = request.headers.get('authorization') ?? '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!/^[A-Za-z0-9_-]{32,512}$/.test(supplied)) return false;
  const expected = createHash('sha256').update(token).digest();
  const actual = createHash('sha256').update(supplied).digest();
  return timingSafeEqual(expected, actual);
}

const WARM_SORTS: JobFilters['sort'][] = ['newest', 'soonest', 'furthest'];

export async function POST(request: Request) {
  if (!process.env.INGEST_TOKEN) {
    return Response.json(
      { error: 'Revalidation is unavailable.' },
      { status: 503, headers: { 'cache-control': 'no-store' } },
    );
  }
  if (!authorized(request)) {
    return Response.json(
      { error: 'Unauthorized' },
      { status: 401, headers: { 'cache-control': 'no-store' } },
    );
  }
  const params = new URL(request.url).searchParams;
  if (params.has('scope')) {
    const scope = params.get('scope');
    const paths =
      scope === 'corporate'
        ? parseCorporateRevalidationQuery(params)
        : scope === 'mock-tests'
          ? parseMockTestRevalidationQuery(params)
          : scope === 'exam-updates'
            ? parseExamUpdateRevalidationQuery(params)
            : parsePaperRevalidationQuery(params);
    if (!paths) {
      return Response.json(
        {
          error:
            scope === 'corporate'
              ? 'Invalid corporate revalidation parameters.'
              : scope === 'mock-tests'
                ? 'Invalid mock-test revalidation parameters.'
                : scope === 'exam-updates'
                  ? 'Invalid exam-update revalidation parameters.'
                  : 'Invalid paper revalidation parameters.',
        },
        { status: 400, headers: { 'cache-control': 'no-store' } },
      );
    }
    const examKey = params.get('examKey');
    if (scope === 'papers' && examKey) {
      revalidateTag(paperHubCacheTag(examKey), { expire: 0 });
    }
    if (scope === 'mock-tests') {
      // Each paper also changes the exam's practice, section and topic pools.
      revalidateTag(
        examKey ? mockTestSetsTag(examKey) : ALL_MOCK_TEST_SETS_TAG,
        { expire: 0 },
      );
    }
    for (const path of paths) {
      revalidatePath(path);
      if (/^\/(?:exam-updates\/[^/]+|papers\/[^/]+\/[^/]+)$/.test(path)) {
        revalidatePath(`${path}/share-image`);
      }
    }
    return Response.json(
      { revalidated: paths },
      { headers: { 'cache-control': 'no-store' } },
    );
  }
  const jobIds = params.getAll('jobId');
  const jobId = jobIds[0];
  if (
    params.size !== jobIds.length ||
    jobIds.length > 1 ||
    (jobId !== undefined && (jobId !== jobId.trim() || !isSafeJobId(jobId)))
  ) {
    return Response.json(
      { error: 'Supply at most one valid jobId.' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }
  if (jobId !== undefined) {
    const path = `/jobs/${jobId}`;
    revalidatePath(path);
    revalidatePath(`${path}/share-image`);
    return Response.json(
      { revalidated: path },
      { headers: { 'cache-control': 'no-store' } },
    );
  }
  // Clear the whole shared `jobs` group, so the warming fetches below —
  // and the next reader of any identity — fetch fresh upstream data
  // instead of being served the previous entry.
  invalidateJobsCache();
  revalidatePath('/sitemap.xml');
  // Warm only common page-one entries, through the same fetch path and
  // cache identity as real readers. A warming failure stays visible in
  // `warmed` and never turns into a cached empty success.
  const warmed: Record<string, boolean> = {};
  for (const sort of WARM_SORTS) {
    const result = await fetchPublicJobs(1, {
      q: '',
      qualification: '',
      sort,
    });
    warmed[sort] = result !== null && !result.freshnessUnconfirmed;
  }
  return Response.json(
    { revalidated: JOBS_CACHE_TAG, warmed },
    { headers: { 'cache-control': 'no-store' } },
  );
}
