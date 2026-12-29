import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fetchPublicJobs } from '../../../../components/jobs/catalogue-grid';
import {
  findJobHub,
  hubBreadcrumbJsonLd,
  hubMetadata,
  isHubRefined,
  parseHubRefineParams,
} from '../../../../components/jobs/job-hubs';
import {
  JobsArchiveView,
  parseArchivePageParam,
} from '../../../../components/jobs/jobs-archive-view';
import { jsonLdHtml } from '@/lib/json-ld';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const hub = findJobHub(slug);
  if (!hub) {
    return {
      title: 'Jobs Not Found',
      robots: { index: false, follow: false },
    };
  }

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

export default async function JobHubPage(props: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await props.params;
  const hub = findJobHub(slug);
  if (!hub) {
    notFound();
  }

  const rawParams = (await props.searchParams) ?? {};
  const page = parseArchivePageParam(rawParams);
  const refine = parseHubRefineParams(hub, rawParams);
  const breadcrumb = hubBreadcrumbJsonLd(hub, process.env.SITE_URL);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml(breadcrumb),
        }}
      />
      <JobsArchiveView status="open" hub={hub} page={page} refine={refine} />
    </>
  );
}
