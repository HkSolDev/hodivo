// The slow part of the list page, on the server, shown behind a skeleton.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { readJobList } from '@/lib/corporate/api';
import { countryName } from '@/lib/corporate/format';
import { pageHref } from '@/lib/corporate/list-query';
import { plural } from '@/lib/corporate/prepare';
import { CorporateJobCard } from './job-card';

export async function JobResults({ query }: { query: URLSearchParams }) {
  const list = await readJobList(query);
  const page = list?.pagination.page ?? 1;
  if (list && page > 1 && !list.data.length) notFound();

  if (!list?.data.length) {
    return (
      <div className="corp-card corp-empty">
        <h2>{list ? 'No matching jobs' : 'That search is not valid'}</h2>
        <p className="corp-muted">
          {list
            ? 'Try clearing a filter or searching another role title.'
            : 'Reset the filters to see open roles.'}
        </p>
        <Link href="/corporate/jobs?country=" className="corp-button">
          Reset filters
        </Link>
      </div>
    );
  }
  const { totalItems, totalPages } = list.pagination;
  const country = query.get('country');
  const placeLabel =
    country && /^[A-Z]{2}$/i.test(country)
      ? ` in ${countryName(country.toUpperCase())}`
      : '';
  return (
    <>
      <div className="corp-results-bar">
        <h2 className="corp-count">
          {plural(totalItems, 'open role', 'open roles')}
          {placeLabel}
        </h2>
      </div>
      <div className="corp-list">
        {list.data.map((job) => (
          <CorporateJobCard key={job.id} job={job} />
        ))}
      </div>
      {(page > 1 || page < totalPages) && (
        <nav className="corp-pages" aria-label="Pages">
          {page > 1 && (
            <Link
              href={pageHref(query, page - 1)}
              className="corp-button corp-button-quiet"
            >
              Previous
            </Link>
          )}
          {page < totalPages && (
            <Link
              href={pageHref(query, page + 1)}
              className="corp-button corp-button-quiet"
            >
              Next
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

export function JobResultsSkeleton() {
  return (
    <div className="corp-list" role="status" aria-label="Loading jobs">
      {[1, 2, 3, 4].map((row) => (
        <div key={row} className="corp-card corp-skeleton" aria-hidden="true">
          <div className="corp-skeleton-main">
            <span className="corp-skeleton-title" />
            <span className="corp-skeleton-company" />
            <span className="corp-skeleton-meta" />
          </div>
          <div className="corp-skeleton-actions">
            <span className="corp-skeleton-btn" />
            <span className="corp-skeleton-icon" />
          </div>
        </div>
      ))}
    </div>
  );
}
