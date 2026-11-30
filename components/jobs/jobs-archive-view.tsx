import type { Metadata } from 'next';
import Link from 'next/link';
import { fetchPublicJobs } from './catalogue-grid';
import { HomeLayoutList } from './home-layout-controls';
import { JobCard } from './job-card';
import { publicPageMetadata } from './job-sharing';
import styles from './catalogue-grid.module.css';

const ARCHIVE_VIEW = {
  layout: 'rows',
  recLayout: 'cards',
  recSort: 'soonest',
} as const;

export type ArchiveStatus = 'open' | 'closed';

export function parseArchivePageParam(
  rawSearchParams: Record<string, string | string[] | undefined>,
): number | null {
  const rawPage = rawSearchParams.page;
  if (Array.isArray(rawPage)) return null;
  const pageText = rawPage ?? '1';
  if (!/^[1-9]\d*$/.test(pageText)) return null;
  const page = Number(pageText);
  return Number.isSafeInteger(page) && page <= 10000 ? page : null;
}

export function archivePath(status: ArchiveStatus, page = 1): string {
  const base = status === 'closed' ? '/jobs/closed' : '/jobs';
  return page > 1 ? `${base}?page=${page}` : base;
}

export function jobsArchiveMetadata(
  status: ArchiveStatus,
  page: number | null,
  origin?: string,
): Metadata {
  if (page === null) {
    return publicPageMetadata({
      title: 'Government Jobs Directory',
      description:
        'Browse open and closed Indian government job notifications on Hodivo.',
      pathname: archivePath(status),
      origin,
      robots: { index: false, follow: true },
    });
  }
  const pageSuffix = page > 1 ? ` — Page ${page}` : '';
  if (status === 'closed') {
    return publicPageMetadata({
      title: `Closed Government Jobs Archive${pageSuffix}`,
      description:
        'Browse past Indian government job notifications whose application window has closed. Review eligibility, vacancies, and official recruitment links on Hodivo.',
      pathname: archivePath('closed', page),
      origin,
    });
  }
  return publicPageMetadata({
    title: `Open Government Jobs Directory${pageSuffix}`,
    description:
      'Browse all currently open Indian government job notifications on Hodivo, with qualification rules, vacancies, and official deadlines.',
    pathname: archivePath('open', page),
    origin,
  });
}

export async function JobsArchiveView({
  status,
  page,
}: {
  status: ArchiveStatus;
  page: number | null;
}) {
  if (page === null) {
    return (
      <div className="notice notice-error">
        <h1>Check your page number</h1>
        <p>Use a valid page number to browse the jobs directory.</p>
        <Link href={archivePath(status)}>Back to directory</Link>
      </div>
    );
  }

  const result = await fetchPublicJobs(page, {
    q: '',
    qualification: '',
    sort: 'newest',
    status,
  });
  const isClosed = status === 'closed';

  return (
    <div className="home-page">
      <section className={styles.catalogue} aria-labelledby="jobs-dir-title">
        <nav className="small muted" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          {' › '}
          {isClosed ? (
            <>
              <Link href="/jobs">Jobs</Link>
              {' › '}
              <span aria-current="page">Closed archive</span>
            </>
          ) : (
            <span aria-current="page">Jobs</span>
          )}
        </nav>

        <div className={`results-heading ${styles.header}`}>
          <div>
            <h1 id="jobs-dir-title">
              {isClosed
                ? 'Closed Government Jobs Archive'
                : 'Open Government Jobs'}
            </h1>
            <p className={`muted ${styles.count}`}>
              {result
                ? `${result.pagination.totalItems} ${isClosed ? 'closed jobs' : 'open jobs'}`
                : isClosed
                  ? 'Past notifications whose application deadline has passed.'
                  : 'Live government job notifications currently accepting applications.'}
            </p>
          </div>
          <nav className="home-result-controls" aria-label="Job status">
            <Link href="/" className="button button-secondary">
              Search &amp; filter jobs
            </Link>
            <Link
              href="/jobs"
              className={!isClosed ? 'button' : 'button button-secondary'}
              aria-current={!isClosed ? 'page' : undefined}
            >
              Open jobs
            </Link>
            <Link
              href="/jobs/closed"
              className={isClosed ? 'button' : 'button button-secondary'}
              aria-current={isClosed ? 'page' : undefined}
            >
              Closed archive
            </Link>
          </nav>
        </div>

        {!result ? (
          <div className="notice notice-error">
            <p>Jobs are temporarily unavailable. Please try again shortly.</p>
          </div>
        ) : result.data.length === 0 ? (
          <div className="panel">
            <h3>
              {isClosed
                ? 'No closed job notifications are archived yet.'
                : 'No open job notifications are listed right now.'}
            </h3>
            <p className="muted">
              <Link href={isClosed ? '/jobs' : '/jobs/closed'}>
                {isClosed ? 'View open jobs' : 'View closed archive'}
              </Link>
            </p>
          </div>
        ) : (
          <>
            <HomeLayoutList
              view={ARCHIVE_VIEW}
              className={`${styles.grid} home-job-list`}
            >
              {result.data.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </HomeLayoutList>

            {result.pagination.totalPages > 1 && (
              <nav className={styles.pagination} aria-label="Job archive pages">
                {result.pagination.page > 1 && (
                  <Link
                    className="button button-secondary"
                    href={archivePath(status, result.pagination.page - 1)}
                    rel="prev"
                  >
                    ← Previous page
                  </Link>
                )}
                <span className="small">
                  Page {result.pagination.page} of{' '}
                  {result.pagination.totalPages}
                </span>
                {result.pagination.page < result.pagination.totalPages && (
                  <Link
                    className="button button-secondary"
                    href={archivePath(status, result.pagination.page + 1)}
                    rel="next"
                  >
                    Next page →
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}
