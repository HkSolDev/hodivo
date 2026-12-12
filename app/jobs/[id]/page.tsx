import { cache, Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  isSafeJobId,
  jobDetailJsonLd,
  jobMetadata,
  jobPath,
  trustedPublicOrigin,
} from '../../../components/jobs/job-sharing';
import {
  fetchPublicJobs,
  type JobsApiResponse,
} from '../../../components/jobs/catalogue-grid';
import { fetchPublicJobsRevalidated } from '../../../components/jobs/jobs-server-cache';
import type { PublicJobItem } from '../../../components/jobs/job-card';
import {
  findJobHub,
  hubBreadcrumbJsonLd,
  hubMetadata,
  isHubRefined,
  parseHubRefineParams,
} from '../../../components/jobs/job-hubs';
import {
  JobsArchiveView,
  parseArchivePageParam,
} from '../../../components/jobs/jobs-archive-view';
import {
  JobDetailContent,
  JobExamUpdatesSection,
  SimilarJobsSectionFallback,
  SimilarJobsSectionShelf,
  type JobDetailData,
} from '../../../components/jobs/job-detail-content';
import { fetchExamUpdatesForJob } from '../../../components/exam-updates/exam-updates-data';
import { resolveAffiliateRecommendation } from '../../../src/lib/affiliate-recommendations';

export const revalidate = 3600;

export function generateStaticParams() {
  return [];
}

function pickSimilarOpenJobs(
  current: JobDetailData,
  candidates: PublicJobItem[],
): PublicJobItem[] {
  const org = (
    current.reviewedDetails?.recruiting_body ??
    current.organization ??
    ''
  )
    .trim()
    .toLowerCase();
  const edu = (current.educationRequired ?? '').trim().toLowerCase();
  return candidates
    .filter((item) => item.id !== current.id)
    .sort((a, b) => {
      const aOrg = org && (a.organization ?? '').toLowerCase().includes(org);
      const bOrg = org && (b.organization ?? '').toLowerCase().includes(org);
      if (aOrg !== bOrg) return aOrg ? -1 : 1;
      const aEdu = edu && (a.educationRequired ?? '').toLowerCase() === edu;
      const bEdu = edu && (b.educationRequired ?? '').toLowerCase() === edu;
      return aEdu === bEdu ? 0 : aEdu ? -1 : 1;
    })
    .slice(0, 6);
}

type JobDetailFetchResult =
  | { status: 'ok'; job: JobDetailData }
  | { status: 'not_found' }
  | { status: 'unavailable' };

const fetchJobDetail = cache(async function fetchJobDetail(
  id: string,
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
        next: { revalidate: 3600 },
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

export async function generateMetadata(props: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await props.params;
  const hub = findJobHub(params.id);
  if (hub) {
    const rawParams = (await props.searchParams) ?? {};
    const page = parseArchivePageParam(rawParams);
    const refine = parseHubRefineParams(hub, rawParams);
    const listing =
      page !== null
        ? await fetchPublicJobs(page, {
            ...hub.filters,
            qualification: refine.qualification,
            sort: refine.sort,
            status: 'open',
          })
        : null;
    return hubMetadata(
      hub,
      page,
      listing?.pagination.totalItems ?? 0,
      process.env.SITE_URL,
      new Date(),
      isHubRefined(hub, refine),
    );
  }
  const result = await fetchJobDetail(params.id);
  if (result.status === 'not_found') {
    return {
      title: 'Job Not Found',
      description:
        'The requested government job notification could not be found on Hodivo.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }
  if (result.status === 'unavailable') {
    throw new Error('Job details temporarily unavailable');
  }
  const metadata = jobMetadata(
    result.job,
    trustedPublicOrigin(process.env.SITE_URL, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }),
  );
  if (result.job.designReview) {
    return {
      ...metadata,
      robots: {
        index: false,
        follow: false,
      },
    };
  }
  return metadata;
}

async function SimilarJobsSection({ job }: { job: JobDetailData }) {
  const listing = await fetchPublicJobsRevalidated<JobsApiResponse>(
    1,
    {
      q: '',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
    3600,
  );
  const similarJobs = listing?.data
    ? pickSimilarOpenJobs(job, listing.data)
    : [];
  return <SimilarJobsSectionShelf jobs={similarJobs} showEmptyFallback />;
}

async function ExamUpdatesSection({ jobSlug }: { jobSlug: string }) {
  const examUpdates = await fetchExamUpdatesForJob(jobSlug);
  return <JobExamUpdatesSection examUpdates={examUpdates} />;
}

export default async function JobDetailPage(props: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.params;
  const hub = findJobHub(params.id);
  if (hub) {
    const rawParams = (await props.searchParams) ?? {};
    const page = parseArchivePageParam(rawParams);
    const refine = parseHubRefineParams(hub, rawParams);
    const breadcrumb = hubBreadcrumbJsonLd(hub, process.env.SITE_URL);
    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(breadcrumb).replace(/</g, '\\u003c'),
          }}
        />
        <JobsArchiveView status="open" hub={hub} page={page} refine={refine} />
      </>
    );
  }
  const result = await fetchJobDetail(params.id);

  if (result.status === 'not_found') {
    notFound();
  }

  if (result.status === 'unavailable') {
    throw new Error('Job details temporarily unavailable');
  }

  if (result.job.slug && params.id !== result.job.slug) {
    permanentRedirect(jobPath(result.job.id, result.job.slug));
  }

  const origin =
    trustedPublicOrigin(process.env.SITE_URL, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  const schemas = !result.job.designReview
    ? jobDetailJsonLd(result.job, origin)
    : [];
  const recommendation = !result.job.designReview
    ? resolveAffiliateRecommendation({
        examKey: result.job.examKey,
        postName: result.job.postName,
        title: result.job.postName,
        organization:
          result.job.organization ?? result.job.source?.name ?? null,
      })
    : null;

  return (
    <>
      {schemas.map((schema, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(schema).replace(/</g, '\\u003c'),
          }}
        />
      ))}
      <JobDetailContent
        job={result.job}
        similarJobsSlot={
          !result.job.designReview ? (
            <Suspense fallback={<SimilarJobsSectionFallback />}>
              <SimilarJobsSection job={result.job} />
            </Suspense>
          ) : null
        }
        examUpdatesSlot={
          !result.job.designReview && result.job.slug ? (
            <Suspense fallback={null}>
              <ExamUpdatesSection jobSlug={result.job.slug} />
            </Suspense>
          ) : null
        }
        recommendation={recommendation}
      />
    </>
  );
}
