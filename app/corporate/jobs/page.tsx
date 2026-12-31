import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { CorporateJobFilters } from '@/components/corporate/list/job-filters';
import {
  JobResults,
  JobResultsSkeleton,
} from '@/components/corporate/list/job-results';
import { TrackingProvider } from '@/components/corporate/shared/tracking-provider';
import { readFilters } from '@/lib/corporate/api';
import {
  listQuery,
  pageHref,
  parsePage,
  type PageParams,
} from '@/lib/corporate/list-query';

type Props = { searchParams: Promise<PageParams> };

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const query = listQuery(await searchParams);
  const rawPage = query.get('page');
  const parsedPage = parsePage(rawPage);
  const page = parsedPage ?? 1;
  const badPage = rawPage !== null && parsedPage === null;
  const filtered = [...query.keys()].some((name) => name !== 'page') || badPage;
  return publicPageMetadata({
    title: page > 1 ? `Corporate jobs — Page ${page}` : 'Corporate jobs',
    description:
      'Looking for your next role? Find fresh jobs from company career pages, see who can apply, then apply on the employer’s page.',
    pathname: pageHref(new URLSearchParams(), page),
    origin: process.env.SITE_URL,
    // Every mix of filters is a new address; only the plain pages are indexed.
    robots: filtered ? { index: false, follow: true } : undefined,
  });
}

export default async function CorporateJobsPage({ searchParams }: Props) {
  const params = await searchParams;
  const query = listQuery(params);
  const filters = await readFilters();
  if (!filters) throw new Error('Corporate filters unavailable');

  // A guess from Cloudflare, only until the person has chosen for themselves,
  // and only for a country that has jobs.
  const guess = (await headers()).get('cf-ipcountry');
  if (
    params.country === undefined &&
    !query.has('city') &&
    filters.places.some((place) => place.countryCode === guess)
  ) {
    query.set('country', guess!);
  }

  // A city left over from another country would silently match nothing.
  const city = query.get('city');
  const country = query.get('country');
  if (
    city &&
    country &&
    !filters.places.some((p) => p.countryCode === country && p.city === city)
  ) {
    query.delete('city');
  }

  // Page 2 and later are awaited, not streamed: a streamed page has already
  // answered 200, and a page past the end must answer 404.
  const results = <JobResults query={query} />;

  return (
    <div className="corp-page">
      <header className="corp-page-header">
        <h1>Corporate jobs</h1>
        <p className="corp-subtitle">
          Looking for your next role? Find one, check you can apply, and
          prepare.
        </p>
      </header>
      <CorporateJobFilters filters={filters} query={query} />
      <TrackingProvider>
        {query.has('page') ? (
          results
        ) : (
          <Suspense key={String(query)} fallback={<JobResultsSkeleton />}>
            {results}
          </Suspense>
        )}
      </TrackingProvider>
    </div>
  );
}
