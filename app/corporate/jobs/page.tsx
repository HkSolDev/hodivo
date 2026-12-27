import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Suspense } from 'react';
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
  type PageParams,
} from '@/lib/corporate/list-query';

type Props = { searchParams: Promise<PageParams> };

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const query = listQuery(await searchParams);
  const filtered = [...query.keys()].some((name) => name !== 'page');
  const page = Number(query.get('page') ?? 1);
  return {
    title: 'Corporate jobs',
    description:
      'Fresh jobs from company career pages. See who can apply, then apply on the employer’s page.',
    alternates: { canonical: pageHref(new URLSearchParams(), page) },
    // Every mix of filters is a new address; only the plain pages are indexed.
    robots: filtered ? { index: false, follow: true } : undefined,
  };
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
          Find roles, check eligibility, and prepare.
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
