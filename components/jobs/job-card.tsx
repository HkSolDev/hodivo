import React, { type ReactNode } from 'react';
import Link from 'next/link';
import {
  shortenQualificationPoint,
  summarizeQualification,
} from '@/lib/jobs/format-qualification';
import styles from './job-card.module.css';
import overview from './home-overview.module.css';
import {
  jobApplicationDaysRemaining,
  jobDeadlineUrgency,
  jobPath,
} from './job-sharing';
import { DepartmentLogo } from '../layout/department-logo';
import { SaveJobButton } from './save-job-button';

export interface PublicJobItem {
  id: string;
  slug?: string | null;
  postName: string;
  departmentLogoPath?: string | null;
  examKey?: string | null;
  organization?: string | null;
  appointmentType?: string | null;
  locations?: string[];
  vacancies: number | null;
  visitorCount?: number | null;
  visitorMetric?: 'views';
  popularityRank?: number;
  applicationLastDate: string | null;
  educationRequired: string | null;
  minEducationLevel?: string | null;
  payLevel?: string | null;
  source: {
    name: string;
  };
}

function formatDate(raw: string | null): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const ADVT_SEGMENT =
  '(?:act\\s+apprentices?|[a-z\\d]+(?:\\s+[a-z][a-z\\d]{2,})?)';
const ADVT_REF_RE = new RegExp(
  `^(?:advt\\.?|advertisement)(?:\\s+no\\.?)?\\s*:?\\s+(?=[a-z\\d./\\s-]*\\d)${ADVT_SEGMENT}(?:[./-]${ADVT_SEGMENT})*(?:\\s*\\(E-\\d+\\))?(?:\\s*,\\s*(?:extended\\s+window|corrigendum|revised|re-?advertisement))?$`,
  'i',
);
const NOTICE_CODE_RE =
  /^(?:[a-z]\(\s*re-?advertisement[^)]*\)\s*)?(?=[a-z\d./-]*\d)[a-z\d]+(?:[./-][a-z\d]+)+$/i;
const E_OFFICE_FILE_ID_RE = /^E-\d+$/i;

// Strips only recognizable advertisement/file reference suffixes on listing cards.
// Keeps full postName in Postgres, detail pages, SEO metadata, and real disambiguators (ES2, trade, etc.).
function listingTitle(postName: string): string {
  const nested =
    /\s+\[advt\.?\s+(?:no\.?\s+)?[a-z\d]+(?:[./-][a-z\d]+)*(?:\s+[a-z][a-z\d]{2,})?(?:[./-][a-z\d]+)*\s*(?:-\s*)?\(([a-z\d-]+)\)\]\s*$/i.exec(
      postName,
    );
  if (nested) {
    // Drop government e-office file IDs like (E-300443); keep post codes like (ES2).
    if (E_OFFICE_FILE_ID_RE.test(nested[1])) {
      return postName.slice(0, nested.index).trimEnd() || postName;
    }
    return `${postName.slice(0, nested.index)} (${nested[1]})`;
  }
  const suffix = /\s+(?:\[([^\[\]]+)\]|\(([^()]+)\))\s*$/.exec(postName);
  if (!suffix) return postName;
  const bracket = suffix[1];
  if (bracket !== undefined) {
    const trimmed = bracket.trim();
    if (
      !ADVT_REF_RE.test(trimmed) &&
      !(/\(\s*re-?advertisement/i.test(bracket) && NOTICE_CODE_RE.test(trimmed))
    ) {
      return postName;
    }
    return postName.slice(0, suffix.index).trimEnd() || postName;
  }
  const reference = suffix[2];
  if (
    !/^(?:advt\.?|advertisement)(?:\s+no\.?)?\s*:?\s+(?=[a-z\d./-]*\d)[a-z\d]+(?:[./-][a-z\d]+)*$/i.test(
      reference.trim(),
    )
  ) {
    return postName;
  }
  return postName.slice(0, suffix.index).trimEnd() || postName;
}

export function JobCard({
  job,
  batchStart,
  recommended = false,
  compact = false,
  preview = false,
  summaryOnly = false,
  homeListing = false,
  listing = false,
  matchSummary,
  actions,
}: {
  job: PublicJobItem;
  batchStart?: number;
  recommended?: boolean;
  compact?: boolean;
  preview?: boolean;
  summaryOnly?: boolean;
  homeListing?: boolean;
  listing?: boolean;
  matchSummary?: ReactNode;
  actions?: ReactNode;
}) {
  const isListing = preview || homeListing || listing;
  const title = isListing ? listingTitle(job.postName) : job.postName;
  const organizationLine = !isListing && (
    <p className={styles.organization} data-job-org>
      {job.organization?.trim() || 'Not specified'}
    </p>
  );
  const visitors = job.visitorCount ?? 0;
  const applyBy = formatDate(job.applicationLastDate);
  const detailHref = jobPath(job.id, job.slug);
  const vacancies = job.vacancies != null && (
    <span className={styles.vacancyPill} data-job-vacancies>
      {job.vacancies.toLocaleString('en-IN')}{' '}
      {job.vacancies === 1 ? 'vacancy' : 'vacancies'}
    </span>
  );
  const visitorCount = !compact &&
    Number.isSafeInteger(visitors) &&
    (visitors > 0 || (preview && job.visitorCount === 0)) && (
      <p className="small muted" data-job-visitors>
        {visitors.toLocaleString('en-IN')}{' '}
        {job.visitorMetric === 'views'
          ? visitors === 1
            ? 'view'
            : 'views'
          : visitors === 1
            ? 'visitor'
            : 'visitors'}
      </p>
    );

  if (preview) {
    return (
      <article className={overview.row} data-job-card>
        <h3 className={overview.title} data-job-title>
          <Link href={detailHref}>
            <DepartmentLogo path={job.departmentLogoPath} />
            {title}
          </Link>
        </h3>
        <div className={overview.meta}>
          <div className={overview.details}>
            {vacancies}
            {visitorCount}
          </div>
          <p className={overview.date} data-job-deadline>
            {applyBy ? (
              <>
                Last date{' '}
                <time dateTime={job.applicationLastDate?.slice(0, 10)}>
                  {applyBy}
                </time>
              </>
            ) : (
              'Deadline not specified'
            )}
          </p>
        </div>
      </article>
    );
  }

  const daysRemaining =
    applyBy !== null
      ? jobApplicationDaysRemaining({
          applicationLastDate: job.applicationLastDate,
        })
      : null;
  const urgency = jobDeadlineUrgency(daysRemaining);
  const closesToday = urgency.daysRemaining === 0;
  const urgentLabel = closesToday
    ? 'Last day to apply'
    : urgency.tier === 'critical'
      ? '1 day left'
      : urgency.tier === 'soon' && urgency.daysRemaining !== null
        ? `${urgency.daysRemaining} days left`
        : null;
  const { points: qualPoints, chips: qualChips } = summarizeQualification(
    job.educationRequired,
  );
  const hasQualification = qualPoints.length > 0;
  const visibleQualPoints = qualPoints.slice(0, 2);
  const hiddenQualCount = Math.max(
    0,
    qualPoints.length - visibleQualPoints.length,
  );
  const appointmentType = job.appointmentType?.trim();
  const hasAppointmentType =
    Boolean(appointmentType) && !/^not specified$/i.test(appointmentType!);

  const location = job.locations?.join(', ');
  const minimumEducation =
    job.minEducationLevel === 'TENTH'
      ? '10th'
      : job.minEducationLevel === 'DIPLOMA'
        ? 'Diploma'
        : null;
  const showAppointment =
    !compact && hasAppointmentType && (!homeListing || !location);
  const body = (
    <>
      <div className={styles.primary}>
        {organizationLine}
        <h3 className={styles.title} data-job-title>
          {compact ? (
            <>
              <DepartmentLogo path={job.departmentLogoPath} />
              {title}
            </>
          ) : (
            <Link href={detailHref}>
              <DepartmentLogo path={job.departmentLogoPath} />
              {title}
            </Link>
          )}
        </h3>
        {(location || showAppointment || (homeListing && minimumEducation)) && (
          <div className={styles.meta}>
            {location && (
              <p>
                {!homeListing && (
                  <span className={styles.metaLabel}>Job location: </span>
                )}
                {location}
              </p>
            )}
            {showAppointment && (
              <p className="muted" data-job-appointment>
                {!homeListing && (
                  <span className={styles.metaLabel}>Appointment: </span>
                )}
                {appointmentType}
              </p>
            )}
            {homeListing && minimumEducation && <p>{minimumEducation}</p>}
          </div>
        )}
        {homeListing && (vacancies || visitorCount) && (
          <div className={styles.listingCounts}>
            {vacancies}
            {visitorCount}
          </div>
        )}
        <div className={styles.primaryStatusRow}>
          <p
            className={styles.deadline}
            data-job-deadline
            data-deadline-urgency={
              urgency.tier === 'critical' || urgency.tier === 'soon'
                ? urgency.tier
                : undefined
            }
          >
            {urgentLabel ? (
              <>
                <span
                  className={
                    urgency.tier === 'critical'
                      ? styles.deadlineToday
                      : styles.deadlineSoon
                  }
                >
                  {urgentLabel}
                </span>{' '}
                <time dateTime={job.applicationLastDate?.slice(0, 10)}>
                  {applyBy}
                </time>
              </>
            ) : applyBy ? (
              `Last date ${applyBy}`
            ) : (
              'Deadline not specified'
            )}
          </p>
          {!homeListing && vacancies}
        </div>
        {matchSummary}
      </div>
      {!homeListing && (!summaryOnly || job.payLevel) && (
        <div className={styles.facts}>
          {!summaryOnly && hasQualification && (
            <div className={styles.qualification}>
              <p className="small muted">Qualification</p>
              {compact || qualPoints.length === 1 ? (
                <p>
                  {compact
                    ? shortenQualificationPoint(qualPoints[0])
                    : qualPoints[0]}
                </p>
              ) : (
                <>
                  {qualChips.length > 0 && (
                    <div className={styles.qualChips}>
                      {qualChips.map((chip) => (
                        <span className={styles.qualChip} key={chip}>
                          {chip}
                        </span>
                      ))}
                    </div>
                  )}
                  <ul className={styles.qualList}>
                    {visibleQualPoints.map((point, idx) => (
                      <li key={`${idx}-${point.slice(0, 24)}`}>
                        {shortenQualificationPoint(point)}
                      </li>
                    ))}
                  </ul>
                  {hiddenQualCount > 0 && (
                    <p className={`small muted ${styles.qualMore}`}>
                      +{hiddenQualCount} more in details
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          {job.payLevel && (
            <p className={`small ${styles.extra}`} data-job-extra>
              {`Pay: ${job.payLevel}`}
            </p>
          )}
          {!summaryOnly && job.popularityRank !== undefined && (
            <p className="small muted">#{job.popularityRank} in Trending</p>
          )}
          {visitorCount}
        </div>
      )}
      {!compact && (
        <div className={styles.actions}>
          {!homeListing && (
            <Link className={styles.open} href={detailHref}>
              View details
            </Link>
          )}
          <div className={styles.secondaryActions}>
            {actions ?? (
              <SaveJobButton
                id={job.id}
                showIcon={homeListing}
                iconOnly={homeListing}
              />
            )}
          </div>
          {homeListing && (
            <Link
              className={styles.open}
              href={detailHref}
              aria-label="View details"
            >
              View
            </Link>
          )}
        </div>
      )}
    </>
  );

  if (compact) {
    return (
      <Link
        href={detailHref}
        className={`${styles.card} ${styles.compact}`}
        data-job-card
      >
        {body}
      </Link>
    );
  }

  return (
    <article
      className={`${styles.card}${recommended ? ` ${styles.recommended}` : ''}`}
      data-job-card
      data-job-batch={batchStart}
      data-home-listing={homeListing || undefined}
    >
      {body}
    </article>
  );
}
