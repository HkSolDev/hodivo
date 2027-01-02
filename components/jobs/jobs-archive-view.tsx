import { Fragment } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  INDIAN_STATES,
  JOB_QUALIFICATIONS,
  PUBLIC_SORT_OPTIONS,
} from '@/frontend/public-job-filters';
import { fetchPublicJobs } from './catalogue-grid';
import { HomeLayoutList } from './home-layout-controls';
import { JobCard } from './job-card';
import { PageNumbers } from './page-numbers';
import {
  DisplayAdPlacement,
  ExamUpdatesAdPreview,
} from './ad-placement-preview';
import { JobsBackToTop } from './jobs-back-to-top';
import { JobsArchiveLoadMore } from './jobs-archive-load-more';
import { StateSelectNav, type StateNavOption } from './job-search-controls';
import {
  FEATURED_DIRECTORY_HUB_SLUGS,
  findEducationHub,
  findJobHub,
  hubHeading,
  hubHref,
  hubListFilters,
  hubPath,
  stateHubSlug,
  type HubRefineParams,
  type JobHub,
} from './job-hubs';
import { publicPageMetadata } from './job-sharing';
import styles from './catalogue-grid.module.css';
import searchStyles from './job-search-controls.module.css';
import layoutStyles from './home-layout-controls.module.css';

function qualificationPillHref(
  qualification: (typeof JOB_QUALIFICATIONS)[number]['value'] | '',
  hub?: JobHub,
  refine?: HubRefineParams,
): string {
  if (hub && refine && hub.group !== 'education') {
    return hubHref(hub, { ...refine, qualification });
  }
  if (!qualification) return '/jobs';
  const target = findEducationHub(qualification);
  if (!target) return '/jobs';
  if (hub && refine) {
    return hubHref(target, { ...refine, qualification });
  }
  return hubPath(target.slug);
}

function buildStateNavOptions(
  hub?: JobHub,
  refine?: HubRefineParams,
): StateNavOption[] {
  const allHref =
    hub && refine
      ? hub.group === 'state'
        ? '/jobs'
        : hubHref(hub, { ...refine, state: '' })
      : '/jobs';
  const items: StateNavOption[] = [
    { value: '', label: 'All states', href: allHref },
  ];
  for (const state of INDIAN_STATES) {
    const href =
      hub && refine
        ? hub.group === 'state'
          ? hubHref({ ...hub, slug: stateHubSlug(state) }, refine)
          : hubHref(hub, { ...refine, state })
        : hubPath(stateHubSlug(state));
    items.push({ value: state, label: state, href });
  }
  return items;
}

const HUB_SORT_OPTIONS = PUBLIC_SORT_OPTIONS;

const ARCHIVE_VIEW = {
  layout: 'rows',
  recLayout: 'cards',
  recSort: 'soonest',
} as const;

export type ArchiveStatus = 'open' | 'closed';

const MAX_ARCHIVE_PAGE = 10000;
const ARCHIVE_FILTERS = { q: '', qualification: '', sort: 'newest' } as const;

export function parseArchivePageParam(
  rawSearchParams: Record<string, string | string[] | undefined>,
): number | null {
  const rawPage = rawSearchParams.page;
  if (Array.isArray(rawPage)) return null;
  const pageText = rawPage ?? '1';
  if (!/^[1-9]\d*$/.test(pageText)) return null;
  const page = Number(pageText);
  return Number.isSafeInteger(page) && page <= MAX_ARCHIVE_PAGE ? page : null;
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
      'Which government jobs can you still apply for? See every open government job, with eligibility, vacancies and last dates.',
    pathname: archivePath('open', page),
    origin,
  });
}

async function loadOpenArchivePage(page: number) {
  'use server';

  if (!Number.isInteger(page) || page < 1 || page > MAX_ARCHIVE_PAGE) {
    return null;
  }
  const result = await fetchPublicJobs(page, {
    ...ARCHIVE_FILTERS,
    status: 'open',
  });
  if (
    !result ||
    result.freshnessUnconfirmed ||
    !Array.isArray(result.data) ||
    !result.data.every((job) => typeof job?.id === 'string') ||
    result.pagination?.page !== page ||
    !Number.isSafeInteger(result.pagination.totalPages) ||
    result.pagination.totalPages < 0
  ) {
    return null;
  }
  return {
    items: result.data,
    nextCursor:
      page < Math.min(result.pagination.totalPages, MAX_ARCHIVE_PAGE)
        ? page + 1
        : null,
  };
}

export async function JobsArchiveView({
  status,
  page,
  hub,
  refine,
  incremental = false,
}: {
  status: ArchiveStatus;
  page: number | null;
  hub?: JobHub;
  refine?: HubRefineParams;
  incremental?: boolean;
}) {
  const baseHref = hub ? hubPath(hub.slug) : archivePath(status);
  if (page === null) {
    return (
      <div className="notice notice-error">
        <h1>Check your page number</h1>
        <p>Use a valid page number to browse the jobs directory.</p>
        <Link href={baseHref}>Back to directory</Link>
      </div>
    );
  }

  const activeRefine: HubRefineParams | undefined = hub
    ? (refine ?? {
        qualification: hub.filters.qualification,
        sort: hub.filters.sort,
        state: hub.filters.state ?? '',
        layout: 'rows',
      })
    : undefined;
  const effectiveFilters = hub
    ? hubListFilters(hub, activeRefine)
    : { ...ARCHIVE_FILTERS, status };
  const result = await fetchPublicJobs(page, effectiveFilters);
  const isClosed = !hub && status === 'closed';
  const viewMode =
    hub && activeRefine
      ? ({ ...ARCHIVE_VIEW, layout: activeRefine.layout } as const)
      : ARCHIVE_VIEW;
  const heading = hub
    ? hubHeading(hub)
    : isClosed
      ? 'Closed Government Jobs Archive'
      : 'Open Government Jobs';
  const featuredHubs =
    !hub && !isClosed
      ? FEATURED_DIRECTORY_HUB_SLUGS.map((slug) => findJobHub(slug)).filter(
          (item): item is JobHub => Boolean(item),
        )
      : [];
  const stateNavOptions = !isClosed
    ? buildStateNavOptions(hub, activeRefine)
    : [];
  const activeQualification =
    hub && activeRefine
      ? activeRefine.qualification
      : !hub && !isClosed
        ? ''
        : undefined;
  const pageHref = (targetPage: number) =>
    hub && activeRefine
      ? hubHref(hub, activeRefine, targetPage)
      : archivePath(status, targetPage);

  const cards = result?.data.map((job, index) => (
    <Fragment key={job.id}>
      <JobCard job={job} listing={!hub && !isClosed} />
      {result.data.length >= 6 &&
        (index === 3 || index === 8) &&
        (isClosed ? (
          <DisplayAdPlacement
            placement="closed-jobs-feed"
            slotId="6556215078"
            houseAd={index === 8}
          />
        ) : process.env.NODE_ENV !== 'production' ? (
          <div style={{ gridColumn: '1 / -1' }}>
            <ExamUpdatesAdPreview variant="bottom" />
          </div>
        ) : null)}
    </Fragment>
  ));
  const listClassName = `${styles.grid} home-job-list`;
  const canAppend =
    incremental &&
    result &&
    result.pagination.page <
      Math.min(result.pagination.totalPages, MAX_ARCHIVE_PAGE);

  return (
    <div className="home-page">
      <section className={styles.catalogue} aria-labelledby="jobs-dir-title">
        <nav className="small muted" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          {' › '}
          {hub || isClosed ? (
            <>
              <Link href="/jobs">Jobs</Link>
              {' › '}
              <span aria-current="page">
                {hub ? hub.label : 'Closed archive'}
              </span>
            </>
          ) : (
            <span aria-current="page">Jobs</span>
          )}
        </nav>

        <div className={styles.hubHeader}>
          <h1 id="jobs-dir-title" tabIndex={-1} className={styles.hubTitle}>
            {heading}
          </h1>
          <p className={styles.hubCount}>
            {result
              ? `${result.pagination.totalItems} ${isClosed ? 'closed jobs' : 'open jobs'}`
              : hub
                ? hub.description
                : isClosed
                  ? 'Past notifications whose application deadline has passed.'
                  : 'Live government job notifications currently accepting applications.'}
          </p>
          {hub && activeRefine && (
            <div
              className={`${layoutStyles.switch} ${styles.hubSwitch}`}
              aria-label="Jobs layout"
            >
              <Link
                href={hubHref(hub, { ...activeRefine, layout: 'rows' })}
                aria-pressed={activeRefine.layout === 'rows'}
              >
                List
              </Link>
              <Link
                href={hubHref(hub, { ...activeRefine, layout: 'cards' })}
                aria-pressed={activeRefine.layout === 'cards'}
              >
                Cards
              </Link>
            </div>
          )}
        </div>

        {(hub || !isClosed) && activeQualification !== undefined && (
          <div className={styles.hubToolbar}>
            <div className={searchStyles.pillGroup}>
              <span className={searchStyles.pillLabel}>Qualification</span>
              <div
                className={searchStyles.pillRail}
                aria-label={
                  hub
                    ? `Filter ${hub.label} jobs by qualification`
                    : 'Filter jobs by qualification'
                }
              >
                <Link
                  href={qualificationPillHref('', hub, activeRefine)}
                  className={searchStyles.pill}
                  aria-pressed={activeQualification === ''}
                >
                  All
                </Link>
                {JOB_QUALIFICATIONS.map((q) => (
                  <Link
                    key={q.value}
                    href={qualificationPillHref(q.value, hub, activeRefine)}
                    className={searchStyles.pill}
                    aria-pressed={activeQualification === q.value}
                  >
                    {q.label}
                  </Link>
                ))}
              </div>
            </div>

            {hub && activeRefine ? (
              <div className={searchStyles.sortBar} aria-label="Sort and state">
                <span className={searchStyles.pillLabel}>Sort</span>
                {HUB_SORT_OPTIONS.map((opt) => (
                  <Link
                    key={opt.value}
                    href={hubHref(hub, { ...activeRefine, sort: opt.value })}
                    className={searchStyles.pill}
                    aria-pressed={activeRefine.sort === opt.value}
                  >
                    {opt.label}
                  </Link>
                ))}
                <StateSelectNav
                  value={activeRefine.state}
                  options={stateNavOptions}
                />
              </div>
            ) : (
              featuredHubs.length > 0 && (
                <div className={searchStyles.sortBar}>
                  <div
                    className={searchStyles.pillRail}
                    aria-label="Browse by category"
                  >
                    {featuredHubs.map((item) => (
                      <Link
                        key={item.slug}
                        href={hubPath(item.slug)}
                        className={searchStyles.pill}
                      >
                        {item.label}
                      </Link>
                    ))}
                  </div>
                  <StateSelectNav
                    id="dir-state-filter"
                    value=""
                    options={stateNavOptions}
                  />
                </div>
              )
            )}
          </div>
        )}

        {!result ? (
          <div className="notice notice-error">
            <p>Jobs are temporarily unavailable. Please try again shortly.</p>
          </div>
        ) : result.data.length === 0 ? (
          <div className="panel">
            <h3>
              {hub
                ? `No open ${hub.label} job notifications are listed right now.`
                : isClosed
                  ? 'No closed job notifications are archived yet.'
                  : 'No open job notifications are listed right now.'}
            </h3>
            <p className="muted">
              <Link href={hub || isClosed ? '/jobs' : '/jobs/closed'}>
                {hub || isClosed ? 'View all open jobs' : 'View closed archive'}
              </Link>
            </p>
          </div>
        ) : (
          <>
            {canAppend ? (
              <JobsArchiveLoadMore
                key={page}
                page={result.pagination.page}
                initialIds={result.data.map(({ id }) => id)}
                loadPage={loadOpenArchivePage}
                view={viewMode}
                className={listClassName}
              >
                {cards}
              </JobsArchiveLoadMore>
            ) : (
              <HomeLayoutList view={viewMode} className={listClassName}>
                {cards}
              </HomeLayoutList>
            )}

            {result.pagination.totalPages > 1 && (
              <nav className={styles.pagination} aria-label="Job archive pages">
                {result.pagination.page > 1 && (
                  <Link
                    className="button button-secondary"
                    href={pageHref(result.pagination.page - 1)}
                    rel="prev"
                  >
                    ← Previous page
                  </Link>
                )}
                <span className="small">
                  Page {result.pagination.page} of{' '}
                  {result.pagination.totalPages}
                </span>
                <PageNumbers
                  current={result.pagination.page}
                  total={Math.min(
                    result.pagination.totalPages,
                    MAX_ARCHIVE_PAGE,
                  )}
                  renderLink={(target) => (
                    <Link href={pageHref(target)} prefetch={false}>
                      {target}
                    </Link>
                  )}
                />
                {result.pagination.page < result.pagination.totalPages && (
                  <Link
                    className="button button-secondary"
                    href={pageHref(result.pagination.page + 1)}
                    prefetch={canAppend ? false : undefined}
                    rel="next"
                  >
                    Next page →
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
        <JobsBackToTop headingId="jobs-dir-title" />
      </section>
    </div>
  );
}
