import { DetailAccordion } from './detail-accordion';
import React, { type ReactNode } from 'react';
import Link from 'next/link';
import {
  splitQualificationPoints,
  splitRoleQualifications,
} from '@/lib/jobs/format-qualification';
import { JobPreviewSaveButton, SimilarJobsShelf } from './job-detail-section';
import { SaveJobButton } from './save-job-button';
import { ApplyJobButton } from './apply-job-button';
import { QualificationPoints } from './qualification-points';
import { DepartmentLogo } from '../layout/department-logo';
import { JobCard, type PublicJobItem } from './job-card';
import { jobApplicationDaysRemaining, jobDeadlineUrgency } from './job-sharing';
import styles from './job-detail-content.module.css';
import { JobActionIcon } from './job-action-icon';
import { JobShareActions } from './job-share-actions';
import { JobSectionNav, type JobNavSection } from './job-section-nav';
import { normalizeYoutubeResources } from './youtube-embed';
import { YoutubePrepPlayer } from './youtube-prep-player';
import {
  HistoricalCutoffsCard,
  type HistoricalCutoffItem,
} from './historical-cutoffs-card';
import { JobPapersCard } from '../papers/job-papers-card';
import type {
  AffiliateRecommendationItem,
  PublicPaperSummaryItem,
} from '../papers/papers-data';
import { CommunityPrompt } from '../community/community-prompt';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import { StudyBooks, type StudyBook } from './study-books';
import { AdPlacementPreview } from './ad-placement-preview';
import { jobDisplayName, jobPath } from './job-sharing';
import {
  examUpdateKindLabel,
  examUpdatePublicationDate,
  examUpdateStageLabel,
  type ExamUpdateSummary,
} from '../exam-updates/exam-updates-data';

type EducationOption = {
  minimum_level?: string | null;
  minimum_marks_percent?: number | null;
  qualification?: string | null;
  subject_requirement?: string | null;
  conditions?: string | null;
};

type AgeRule = {
  category?: string | null;
  gender?: string | null;
  min_age?: number | null;
  max_age?: number | null;
  relaxation_years?: number | null;
  conditions?: string | null;
};

type EligibilityRules = {
  gender_requirement?: string | null;
  category_requirement?: string[] | null;
  education_options?: EducationOption[] | null;
  age_rules?: AgeRule[] | null;
  relaxation_combination_rule?: string | null;
};

export type ReviewedPay = {
  minimum_amount?: number | null;
  maximum_amount?: number | null;
  currency?: string | null;
  period?: string | null;
  conditions?: string | null;
};

export type ReviewedExperienceRule = {
  minimum_years?: number | null;
  conditions?: string | null;
};

export type ReviewedFeeRule = {
  categories?: string[] | null;
  amount?: number | null;
  currency?: string | null;
  conditions?: string | null;
};

export type ReviewedVacancyCount = {
  category?: string | null;
  region_or_organisation?: string | null;
  reservation_type?: string | null;
  count?: number | null;
};

export type ReviewedCategoryVacancy = {
  category?: string | null;
  count?: number | null;
};

export type ReviewedSyllabusItem = {
  stage?: string | null;
  subject?: string | null;
  marks?: string | null;
  topics?: string[] | null;
};

export type ReviewedYoutubeResource = {
  title?: string | null;
  url?: string | null;
  channel?: string | null;
  topics?: string[] | null;
};

export interface ReviewedDetails {
  post_name?: string | null;
  recruiting_body?: string | null;
  advertisement_number?: string | null;
  vacancies?: number | null;
  category_wise_vacancies?: ReviewedCategoryVacancy[] | null;
  vacancy_breakdown?: ReviewedVacancyCount[] | null;
  application_start_date?: string | null;
  application_last_date?: string | null;
  official_posted_date?: string | null;
  fee_payment_last_date?: string | null;
  exam_dates?: string[] | null;
  pay?: ReviewedPay | null;
  pay_level?: string | null;
  min_age?: number | null;
  max_age?: number | null;
  age_as_on_date?: string | null;
  education_required?: string | null;
  post_group?: string | null;
  min_education_level?: string | null;
  min_marks_percent?: number | null;
  category_relaxation_applies?: boolean | null;
  category_relaxation_rules?: Record<string, unknown> | null;
  nationality_requirement?: string | null;
  employment_type?: string | null;
  locations?: string[] | null;
  experience_rules?: ReviewedExperienceRule[] | null;
  fee_rules?: ReviewedFeeRule[] | null;
  selection_process?: string[] | null;
  application_steps?: string[] | null;
  documents_required?: string[] | null;
  language_requirements?: string[] | null;
  other_requirements?: string[] | null;
  official_site_url?: string | null;
  apply_url?: string | null;
  official_syllabus?: ReviewedSyllabusItem[] | null;
  youtube_resources?: ReviewedYoutubeResource[] | null;
  historical_cutoffs?: HistoricalCutoffItem[] | null;
}

export interface JobDetailData {
  id: string;
  slug?: string | null;
  examKey?: string | null;
  studyBooks?: StudyBook[] | null;
  papers?: PublicPaperSummaryItem[] | null;
  postName: string;
  organization?: string | null;
  seoTitle?: string | null;
  departmentLogoPath?: string | null;
  postGroup?: string | null;
  payLevel?: string | null;
  vacancies?: number | null;
  applicationLastDate?: string | null;
  officialPostedDate?: string | null;
  ageAsOnDate?: string | null;
  minAge?: number | null;
  maxAge?: number | null;
  educationRequired?: string | null;
  minEducationLevel?: string | null;
  minMarksPercent?: number | null;
  categoryRelaxationApplies?: boolean | null;
  categoryRelaxationRules?: Record<string, unknown> | null;
  eligibilityRules?: EligibilityRules | null;
  reviewedDetails?: ReviewedDetails | null;
  designReview?: boolean;
  source?: {
    name?: string | null;
    url?: string | null;
    notificationPdfUrl?: string | null;
    officialSiteUrl?: string | null;
    applyUrl?: string | null;
    fetchedAt?: string | null;
  } | null;
}

function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

function hasAnnouncedDate(value: string | null | undefined): value is string {
  const date = typeof value === 'string' ? value.trim() : '';
  return Boolean(
    date &&
    !/^(?:not (?:yet )?announced|to be announced|tba|tbd|—|-)\.?$/i.test(date),
  );
}

type CoreCategoryKey = 'General' | 'OBC' | 'SC' | 'ST';

const CORE_CATEGORY_ORDER: readonly CoreCategoryKey[] = [
  'General',
  'OBC',
  'SC',
  'ST',
];

function isValidVacancyCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function matchCoreCategory(
  raw: string | null | undefined,
): CoreCategoryKey | null {
  const value = raw?.trim();
  if (!value) return null;
  const normalized = value.toLowerCase().replace(/\s+/g, ' ');
  if (
    /^(?:ur|unreserved|general|gen|general\s*\/\s*ur|ur\s*\/\s*general|general\s*\(\s*ur\s*\)|ur\s*\(\s*general\s*\))$/.test(
      normalized,
    )
  ) {
    return 'General';
  }
  if (
    /^(?:obc|obc[-_\s]ncl|obc\s*\(\s*ncl\s*\)|other backward class(?:es)?(?:\s*\(\s*obc\s*\))?)$/.test(
      normalized,
    )
  ) {
    return 'OBC';
  }
  if (/^(?:sc|scheduled castes?(?:\s*\(\s*sc\s*\))?)$/.test(normalized)) {
    return 'SC';
  }
  if (/^(?:st|scheduled tribes?(?:\s*\(\s*st\s*\))?)$/.test(normalized)) {
    return 'ST';
  }
  return null;
}

const INLINE_CATEGORY_COUNT_RE =
  /\b(UR|Unreserved|General|Gen|OBC(?:\s*\([^)]*\))?|SC|ST)\s*[:=-]\s*(\d+)\b/gi;
const UNNUMBERED_CORE_CATEGORY_RE =
  /\b(UR|Unreserved|General|OBC|SC|ST)\b(?!\s*(?:\([^)]*\)\s*)?[:=-]\s*\d)/i;

function isExcludedReservationType(
  reservationType: string | null | undefined,
): boolean {
  if (typeof reservationType !== 'string') return false;
  const normalized = reservationType.trim().toLowerCase();
  return normalized === 'horizontal' || normalized === 'total';
}

function extractCoreCategoryVacancies(
  canonical: ReviewedCategoryVacancy[] | null | undefined,
  breakdown: ReviewedVacancyCount[],
): Array<{ category: CoreCategoryKey; count: number }> {
  if (Array.isArray(canonical)) {
    const canonicalTotals = new Map<CoreCategoryKey, number>();
    for (const item of canonical) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const key = matchCoreCategory(item.category);
      if (!key || !isValidVacancyCount(item.count)) continue;
      if (!canonicalTotals.has(key)) {
        canonicalTotals.set(key, item.count);
      }
    }
    if (canonicalTotals.size > 0) {
      return CORE_CATEGORY_ORDER.flatMap((category) => {
        const count = canonicalTotals.get(category);
        return count !== undefined ? [{ category, count }] : [];
      });
    }
  }

  const totals = new Map<CoreCategoryKey, number>();
  for (const item of breakdown) {
    if (isExcludedReservationType(item.reservation_type)) continue;
    const directKey = matchCoreCategory(item.category);
    if (directKey && isValidVacancyCount(item.count)) {
      totals.set(directKey, (totals.get(directKey) ?? 0) + item.count);
      continue;
    }
    if (typeof item.category !== 'string') continue;
    const matches = [...item.category.matchAll(INLINE_CATEGORY_COUNT_RE)];
    if (matches.length === 0) continue;
    // Skip incomplete inline summaries like "(UR: 32, OBC: 24, EWS, SC, ST)" where some categories lack counts.
    if (UNNUMBERED_CORE_CATEGORY_RE.test(item.category)) return [];
    for (const match of matches) {
      const key = matchCoreCategory(match[1]);
      const count = Number.parseInt(match[2], 10);
      if (!key || !isValidVacancyCount(count)) continue;
      totals.set(key, (totals.get(key) ?? 0) + count);
    }
  }
  return CORE_CATEGORY_ORDER.flatMap((category) => {
    const count = totals.get(category);
    return count !== undefined ? [{ category, count }] : [];
  });
}

function formatDate(value: string | null | undefined): string | null {
  if (!hasAnnouncedDate(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function ageRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  if (min != null && max != null) return `${min}–${max} years`;
  if (max != null) return `Up to ${max} years`;
  if (min != null) return `At least ${min} years`;
  return null;
}

function formatEducationLevel(value: string): string {
  const labels: Record<string, string> = {
    TENTH: '10th pass',
    TWELFTH: '12th pass',
    DIPLOMA: 'Diploma',
    BACHELOR: 'Bachelor’s degree',
    BACHELORS: 'Bachelor’s degree',
    MASTER: 'Master’s degree',
    MASTERS: 'Master’s degree',
    PHD: 'Doctorate',
  };
  return labels[value] ?? value;
}

function formatCurrency(amount: number, currency?: string | null): string {
  const formatted = amount.toLocaleString('en-IN');
  if (currency?.toUpperCase() === 'INR') {
    return `₹${formatted}`;
  }
  if (currency?.toUpperCase() === 'USD') {
    return `$${formatted}`;
  }
  return currency
    ? `${currency} ${formatted}`
    : `${formatted} (currency unspecified)`;
}

function formatPay(pay: ReviewedPay | null | undefined): string | null {
  if (!pay) return null;
  const { minimum_amount, maximum_amount, currency, period } = pay;
  const hasMin = typeof minimum_amount === 'number';
  const hasMax = typeof maximum_amount === 'number';

  if (!hasMin && !hasMax) return null;

  let amountStr = '';
  if (hasMin && hasMax) {
    if (minimum_amount === maximum_amount) {
      amountStr = formatCurrency(minimum_amount, currency);
    } else {
      amountStr = `${formatCurrency(minimum_amount, currency)} – ${formatCurrency(maximum_amount, currency)}`;
    }
  } else if (hasMin) {
    amountStr = `From ${formatCurrency(minimum_amount, currency)}`;
  } else if (hasMax) {
    amountStr = `Up to ${formatCurrency(maximum_amount, currency)}`;
  }

  if (period && period.trim()) {
    return `${amountStr} (${period.trim()})`;
  }
  return amountStr;
}

function formatFee(rule: ReviewedFeeRule): string {
  if (rule.amount === 0) {
    return `Free / Nil (${formatCurrency(0, rule.currency)})`;
  }
  if (typeof rule.amount === 'number') {
    return formatCurrency(rule.amount, rule.currency);
  }
  return rule.conditions?.trim() ? 'See conditions' : 'See recruitment notice';
}

function formatExperience(rule: ReviewedExperienceRule): string {
  if (rule.minimum_years === 0) {
    return 'No minimum experience required (0 years)';
  }
  if (typeof rule.minimum_years === 'number') {
    return `${rule.minimum_years} ${rule.minimum_years === 1 ? 'year' : 'years'}`;
  }
  return rule.conditions?.trim()
    ? 'Experience required'
    : 'See recruitment notice';
}

function recruitmentNotice(
  source: JobDetailData['source'],
  reviewedDetails?: ReviewedDetails | null,
): string | null {
  return (
    safeUrl(source?.notificationPdfUrl) ??
    safeUrl(source?.url) ??
    safeUrl(reviewedDetails?.official_site_url)
  );
}

function RecruitmentNoticeLink({
  source,
  reviewedDetails,
  previewOnly = false,
  className,
}: {
  source: JobDetailData['source'];
  reviewedDetails?: ReviewedDetails | null;
  previewOnly?: boolean;
  className?: string;
}) {
  const href = recruitmentNotice(source, reviewedDetails);
  if (previewOnly) {
    return (
      <span className={`${styles.resourceLink} ${className ?? ''}`}>
        Recruitment notice{' '}
        <span className={styles.previewOnly}>Preview only</span>
      </span>
    );
  }
  return href ? (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      Read the recruitment notice ↗
    </a>
  ) : null;
}

function Unavailable({
  children,
  source,
  reviewedDetails,
  previewOnly = false,
}: {
  children: ReactNode;
  source: JobDetailData['source'];
  reviewedDetails?: ReviewedDetails | null;
  previewOnly?: boolean;
}) {
  const noticeUrl = recruitmentNotice(source, reviewedDetails);
  return (
    <p className={styles.unavailable}>
      {children}{' '}
      {noticeUrl || previewOnly ? (
        <RecruitmentNoticeLink
          source={source}
          reviewedDetails={reviewedDetails}
          previewOnly={previewOnly}
        />
      ) : null}
    </p>
  );
}

function SummaryTile({
  label,
  compactLabel,
  value,
  compactValues,
  categories,
  icon,
  badge,
  note,
  link,
}: {
  label: string;
  compactLabel?: string;
  value: string | string[];
  compactValues?: string[];
  categories?: (string | undefined)[];
  icon: 'calendar' | 'fee' | 'vacancies';
  badge?: string | null;
  note?: string | null;
  link?: { href: string; label: string } | null;
}) {
  const lines = Array.isArray(value) ? value : [value];
  return (
    <div className={styles.tile}>
      <dt>
        <span className={compactLabel ? styles.fullTileText : undefined}>
          {label}
        </span>
        {compactLabel && (
          <span className={styles.compactTileText}>{compactLabel}</span>
        )}
        {badge ? <span className={styles.tileBadge}>{badge}</span> : null}
        <JobActionIcon name={icon} />
      </dt>
      <dd>
        {lines.map((line, index) => (
          <span
            key={`${index}-${line}`}
            className={lines.length > 1 ? styles.tileLine : styles.tileValue}
          >
            {compactValues ? (
              <>
                <span className={styles.fullTileText}>
                  {line}
                  {categories?.[index] && (
                    <span className={styles.tileCategory}>
                      {' '}
                      · {categories[index]}
                    </span>
                  )}
                </span>
                <span className={styles.compactTileText}>
                  {compactValues[index]}
                </span>
              </>
            ) : (
              line
            )}
          </span>
        ))}
        {note ? <span className={styles.tileNote}>{note}</span> : null}
        {link ? <a href={link.href}>{link.label}</a> : null}
      </dd>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ExternalLink({
  href,
  children,
  previewOnly = false,
  className,
  icon,
}: {
  href: string | null | undefined;
  children: ReactNode;
  previewOnly?: boolean;
  className?: string;
  icon?: 'external' | 'document';
}) {
  const safeHref = safeUrl(href);
  if (previewOnly) {
    return (
      <span className={`${styles.resourceLink} ${className ?? ''}`}>
        {icon && <JobActionIcon name={icon} />}
        {children} <span className={styles.previewOnly}>Preview only</span>
      </span>
    );
  }
  return safeHref ? (
    <a
      className={`${styles.resourceLink} ${className ?? ''}`}
      href={safeHref}
      target="_blank"
      rel="noreferrer"
    >
      {icon === 'document' && <JobActionIcon name="document" />}
      {children}
      {icon === 'external' ? <JobActionIcon name="external" /> : !icon && ' ↗'}
    </a>
  ) : null;
}

export function SimilarJobsSectionFallback() {
  return (
    <section id="similar-jobs" className={styles.card}>
      <h2>Similar open jobs</h2>
      <p className="small muted">Loading similar open jobs…</p>
      <Link href="/jobs">Browse open jobs →</Link>
    </section>
  );
}

export function SimilarJobsSectionShelf({
  jobs,
  showEmptyFallback = false,
}: {
  jobs: PublicJobItem[];
  showEmptyFallback?: boolean;
}) {
  if (!jobs.length) {
    if (!showEmptyFallback) return null;
    return (
      <section id="similar-jobs" className={styles.card}>
        <h2>Similar open jobs</h2>
        <Link href="/jobs">Browse open jobs →</Link>
      </section>
    );
  }
  return (
    <SimilarJobsShelf
      id="similar-jobs"
      title="Similar open jobs"
      viewAllHref="/jobs"
      classNames={{
        section: styles.similarSection,
        header: styles.similarHeader,
        actions: styles.similarActions,
        stepButton: styles.stepButton,
        rail: styles.similarRail,
      }}
    >
      {jobs.map((item) => (
        <JobCard key={item.id} job={item} compact summaryOnly />
      ))}
    </SimilarJobsShelf>
  );
}

export function JobExamUpdatesSection({
  examUpdates,
}: {
  examUpdates: ExamUpdateSummary[];
}) {
  if (!examUpdates.length) return null;
  return (
    <section id="exam-updates" className={styles.card}>
      <h2>Exam updates</h2>
      <ul className={styles.bulletList}>
        {examUpdates.map((update) => {
          const meta = [
            examUpdateKindLabel(update.kind),
            examUpdateStageLabel(update.stage),
            examUpdatePublicationDate(update)?.text,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={update.id}>
              <Link href={`/exam-updates/${encodeURIComponent(update.slug)}`}>
                {update.title}
              </Link>
              {meta ? <span className="small muted"> · {meta}</span> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function JobDetailContent({
  job,
  similarJobs = [],
  similarJobsSlot,
  examUpdates = [],
  examUpdatesSlot,
  recommendation = null,
  studyResourcesSlot,
}: {
  job: JobDetailData;
  similarJobs?: PublicJobItem[];
  similarJobsSlot?: ReactNode;
  examUpdates?: ExamUpdateSummary[];
  examUpdatesSlot?: ReactNode;
  recommendation?: AffiliateRecommendationItem | null;
  studyResourcesSlot?: ReactNode;
}) {
  const source = job.source;
  const reviewed = job.reviewedDetails;
  const rules = job.eligibilityRules;
  const previewOnly = Boolean(job.designReview);
  const adSlotId = previewOnly ? undefined : '7623407248';

  const organization = job.organization || reviewed?.recruiting_body;
  const deadlineRaw =
    reviewed?.application_last_date ?? job.applicationLastDate;
  const deadline = formatDate(deadlineRaw);
  const daysRemaining = jobApplicationDaysRemaining(job);
  const applicationStart = new Date(reviewed?.application_start_date ?? '');
  const applicationWindowDays = Number.isFinite(applicationStart.getTime())
    ? jobApplicationDaysRemaining(job, applicationStart)
    : null;
  const deadlineUrgency = jobDeadlineUrgency(
    daysRemaining,
    applicationWindowDays,
  );
  const isClosed = !previewOnly && daysRemaining !== null && daysRemaining < 0;
  const timeRemaining =
    daysRemaining === null || daysRemaining < 0
      ? null
      : daysRemaining === 0
        ? 'Closes today'
        : daysRemaining === 1
          ? '1 day left'
          : `${daysRemaining} days left`;

  const applyUrl = safeUrl(reviewed?.apply_url) ?? safeUrl(source?.applyUrl);
  const noticeUrl = recruitmentNotice(source, reviewed);

  // Education / Qualifications
  const educationRequired =
    job.educationRequired ?? reviewed?.education_required;
  const minEducationLevel =
    job.minEducationLevel ?? reviewed?.min_education_level;
  const minMarksPercent = job.minMarksPercent ?? reviewed?.min_marks_percent;
  const educationOptions =
    rules?.education_options?.filter(
      (option) =>
        option.qualification || option.minimum_level || option.conditions,
    ) ?? [];

  const roleQualifications = educationOptions.length
    ? []
    : splitRoleQualifications(educationRequired);
  // Age requirements
  const minAge = job.minAge ?? reviewed?.min_age;
  const maxAge = job.maxAge ?? reviewed?.max_age;
  const baseAge = ageRange(minAge, maxAge);
  const ageAsOnRaw = job.ageAsOnDate ?? reviewed?.age_as_on_date;
  const ageAsOn = formatDate(ageAsOnRaw);
  const ageRules =
    rules?.age_rules?.filter(
      (rule) =>
        rule.category ||
        rule.gender ||
        rule.min_age != null ||
        rule.max_age != null,
    ) ?? [];
  const relaxations = Object.entries(
    job.categoryRelaxationRules ?? reviewed?.category_relaxation_rules ?? {},
  ).filter((entry): entry is [string, number] => typeof entry[1] === 'number');

  // Applicant requirements
  const nationality = reviewed?.nationality_requirement;
  const hasApplicantRequirements =
    Boolean(rules?.gender_requirement) ||
    Boolean(rules?.category_requirement?.length) ||
    Boolean(nationality);

  // Vacancies, Pay and Employment
  const vacancies = job.vacancies ?? reviewed?.vacancies;
  const payLevel = job.payLevel ?? reviewed?.pay_level;
  const postGroup = job.postGroup ?? reviewed?.post_group;
  const employmentType = reviewed?.employment_type;
  const formattedPay = formatPay(reviewed?.pay);
  const payConditions = reviewed?.pay?.conditions;
  const locations =
    reviewed?.locations?.filter(
      (l): l is string => typeof l === 'string' && Boolean(l.trim()),
    ) ?? [];
  const breakdown = Array.isArray(reviewed?.vacancy_breakdown)
    ? reviewed.vacancy_breakdown.filter((b): b is ReviewedVacancyCount =>
        Boolean(
          b &&
          typeof b === 'object' &&
          !Array.isArray(b) &&
          isValidVacancyCount(b.count),
        ),
      )
    : [];
  const coreCategoryVacancies = extractCoreCategoryVacancies(
    reviewed?.category_wise_vacancies,
    breakdown,
  );
  const hasVacanciesPay =
    vacancies != null ||
    Boolean(payLevel) ||
    Boolean(postGroup) ||
    Boolean(employmentType) ||
    Boolean(formattedPay) ||
    Boolean(payConditions) ||
    locations.length > 0 ||
    breakdown.length > 0 ||
    coreCategoryVacancies.length > 0;

  // Experience rules
  const experienceRules =
    reviewed?.experience_rules?.filter(
      (rule) =>
        rule &&
        (typeof rule.minimum_years === 'number' ||
          (typeof rule.conditions === 'string' && rule.conditions.trim())),
    ) ?? [];

  // Fee rules
  const feeRules =
    reviewed?.fee_rules?.filter(
      (rule) =>
        rule &&
        (typeof rule.amount === 'number' ||
          (Array.isArray(rule.categories) && rule.categories.length > 0) ||
          (typeof rule.conditions === 'string' && rule.conditions.trim())),
    ) ?? [];
  const feeLastDate = formatDate(reviewed?.fee_payment_last_date);
  const hasSharedDeadline = Boolean(deadline && deadline === feeLastDate);
  const separateFeeDeadline = hasSharedDeadline ? null : feeLastDate;
  const hasFees = feeRules.length > 0 || Boolean(separateFeeDeadline);

  const feeAmounts = [
    ...new Set(
      feeRules.flatMap(({ amount, currency }) =>
        typeof amount === 'number' ? [formatCurrency(amount, currency)] : [],
      ),
    ),
  ];
  const feeSummary = feeAmounts.length <= 2 ? feeAmounts.join(' or ') : '';

  const quickFacts = [
    {
      label: 'Recruiting body',
      value: reviewed?.recruiting_body || source?.name || organization,
    },
    { label: 'Location', value: locations.join(', ') },
    {
      label: 'Vacancies',
      value: vacancies != null ? `${vacancies} posts` : null,
    },
    { label: 'Pay scale', value: formattedPay ?? payLevel },
    { label: 'Age limit', value: baseAge },
    {
      label: 'Application fee',
      value: hasFees ? (
        <>
          {feeSummary && `${feeSummary} · `}
          <a href="#fees">
            {feeSummary ? 'See categories' : 'See fee details'}
          </a>
        </>
      ) : null,
    },
  ].filter(({ value }) => Boolean(value));

  // Selection process
  const selectionProcess =
    reviewed?.selection_process?.filter(
      (step): step is string =>
        typeof step === 'string' && Boolean(step.trim()),
    ) ?? [];
  const officialSyllabus = Array.isArray(reviewed?.official_syllabus)
    ? reviewed.official_syllabus.filter(
        (item) =>
          item &&
          (item.subject?.trim() ||
            (Array.isArray(item.topics) && item.topics.length > 0)),
      )
    : [];
  const youtubeResources = normalizeYoutubeResources(
    reviewed?.youtube_resources,
  );
  const historicalCutoffs = Array.isArray(reviewed?.historical_cutoffs)
    ? reviewed.historical_cutoffs.filter(
        (item) =>
          item &&
          (item.post ||
            item.stage ||
            typeof item.examYear === 'number' ||
            (item.cutoffs && Object.keys(item.cutoffs).length > 0)),
      )
    : [];

  // Application steps
  const applicationSteps =
    reviewed?.application_steps?.filter(
      (step): step is string =>
        typeof step === 'string' && Boolean(step.trim()),
    ) ?? [];

  // Documents required
  const documentsRequired =
    reviewed?.documents_required?.filter(
      (doc): doc is string => typeof doc === 'string' && Boolean(doc.trim()),
    ) ?? [];

  // Additional requirements & dates
  const officialPostedDate = formatDate(
    job.officialPostedDate ?? reviewed?.official_posted_date,
  );
  const appStartDate = formatDate(reviewed?.application_start_date);
  const examDates = reviewed?.exam_dates?.filter(hasAnnouncedDate) ?? [];
  const languageRequirements =
    reviewed?.language_requirements?.filter(
      (l): l is string => typeof l === 'string' && Boolean(l.trim()),
    ) ?? [];
  const otherRequirements =
    reviewed?.other_requirements?.filter(
      (r): r is string => typeof r === 'string' && Boolean(r.trim()),
    ) ?? [];
  const hasDates = Boolean(
    officialPostedDate || appStartDate || deadline || examDates.length,
  );
  const hasAdditional =
    languageRequirements.length > 0 || otherRequirements.length > 0;

  // Recruitment links
  const notificationPdf = safeUrl(source?.notificationPdfUrl);
  const listingUrl = safeUrl(source?.url);
  const extraOfficialLink =
    !previewOnly &&
    listingUrl &&
    new URL(listingUrl).pathname !== '/' &&
    listingUrl !== applyUrl &&
    listingUrl !== noticeUrl
      ? listingUrl
      : null;

  const papers = Array.isArray(job.papers) ? job.papers : [];
  const hasExamPrep = Boolean(
    officialSyllabus.length || historicalCutoffs.length || papers.length,
  );

  const contentId = 'job-details';
  const navSections: JobNavSection[] = [
    { id: 'qualification', label: 'Qualification' },
    ...(recommendation || studyResourcesSlot || job.studyBooks?.length
      ? [{ id: 'study-resources', label: 'Study resources' }]
      : []),
    ...(hasDates || hasFees
      ? [{ id: 'dates-fees', label: 'Dates & fees' }]
      : []),
    { id: 'eligibility', label: 'Eligibility & documents' },
    ...(examUpdates.length
      ? [{ id: 'exam-updates', label: 'Exam updates' }]
      : examUpdatesSlot
        ? [{ id: 'exam-updates', label: 'Exam updates', optional: true }]
        : []),
    ...(hasExamPrep ? [{ id: 'exam-prep', label: 'Exam prep' }] : []),
    ...(youtubeResources.length
      ? [{ id: 'videos', label: 'Prep videos' }]
      : []),
    ...(similarJobs.length || similarJobsSlot
      ? [{ id: 'similar-jobs', label: 'Similar jobs' }]
      : []),
    { id: 'prepare-tools', label: 'Form & typing tools' },
    ...(extraOfficialLink ? [{ id: 'links', label: 'Official links' }] : []),
  ];

  const applicationLinks = isClosed ? (
    <>
      <Link
        href={similarJobs.length || similarJobsSlot ? '#similar-jobs' : '/jobs'}
      >
        {similarJobs.length || similarJobsSlot
          ? 'View similar open jobs'
          : 'Browse open jobs'}
      </Link>
      <RecruitmentNoticeLink
        source={source}
        reviewedDetails={reviewed}
        previewOnly={previewOnly}
      />
    </>
  ) : applyUrl ? (
    <>
      {previewOnly ? (
        <ExternalLink
          href={applyUrl}
          previewOnly={previewOnly}
          className={styles.primaryAction}
          icon="external"
        >
          Preview application details
        </ExternalLink>
      ) : (
        <ApplyJobButton
          id={job.id}
          applyUrl={applyUrl}
          className={`${styles.resourceLink} ${styles.primaryAction}`}
        />
      )}
      <ExternalLink href={noticeUrl} previewOnly={previewOnly} icon="document">
        {notificationPdf
          ? 'Official notification (PDF)'
          : 'View recruitment notice'}
      </ExternalLink>
    </>
  ) : noticeUrl || previewOnly ? (
    <ExternalLink
      href={noticeUrl}
      previewOnly={previewOnly}
      className={styles.primaryAction}
      icon="document"
    >
      {previewOnly ? 'Preview recruitment notice' : 'View recruitment notice'}
    </ExternalLink>
  ) : null;

  const jobActions = (
    <>
      {!job.designReview ? (
        <JobShareActions id={job.id} title={job.postName} />
      ) : null}
      {job.designReview ? (
        <JobPreviewSaveButton id={job.id} />
      ) : (
        <SaveJobButton
          id={job.id}
          className="button button-secondary"
          showIcon
        />
      )}
    </>
  );

  return (
    <article className={`${styles.page} job-detail`}>
      <header className={styles.header}>
        <div className={styles.mobileActionRow}>
          <nav
            className={`${styles.panelActions} ${styles.heroActions}`}
            aria-label="Job actions"
          >
            {jobActions}
          </nav>
          {timeRemaining ? (
            <span
              className={styles.heroCountdown}
              data-deadline-urgency={deadlineUrgency.tier}
            >
              {timeRemaining}
            </span>
          ) : null}
        </div>
        <div className={styles.heroBadges}>
          {organization ? (
            <span className={styles.orgBadge}>{organization}</span>
          ) : null}
          {isClosed ? (
            <span className={styles.metaBadge}>Applications closed</span>
          ) : daysRemaining !== null ? (
            <span className={styles.statusBadge}>Active notice</span>
          ) : null}
          {timeRemaining ? (
            <span
              className={styles.heroCountdown}
              data-deadline-urgency={deadlineUrgency.tier}
            >
              {timeRemaining}
            </span>
          ) : null}
        </div>
        <h1>
          <DepartmentLogo path={job.departmentLogoPath} size={44} />
          {jobDisplayName(job)}
        </h1>
        <div className={styles.heroMetadata}>
          {job.designReview ? (
            <span className={styles.metaBadge}>
              Complete example · fictional recruitment
            </span>
          ) : null}
          {reviewed?.advertisement_number ? (
            <span className={styles.metaBadge}>
              Advt. No. {reviewed.advertisement_number}
            </span>
          ) : null}
          {officialPostedDate ? (
            <span className={styles.metaBadge}>
              Published {officialPostedDate}
            </span>
          ) : null}
        </div>
        {!organization ? (
          <Unavailable
            source={source}
            reviewedDetails={reviewed}
            previewOnly={previewOnly}
          >
            Recruiting organization unavailable here. Verify in the recruitment
            notice.
          </Unavailable>
        ) : null}
        <dl className={styles.summary} aria-label="Job at a glance">
          <SummaryTile
            label="Total vacancies"
            compactLabel="Vacancies"
            icon="vacancies"
            value={vacancies != null ? `${vacancies} posts` : 'See notice'}
            note={locations.length ? locations.join(', ') : null}
            link={
              hasVacanciesPay
                ? { href: '#vacancies-pay', label: 'Vacancies & pay' }
                : null
            }
          />
          {coreCategoryVacancies.length > 0 ? (
            <div className={styles.tile}>
              <dt>
                <span>Category-wise</span>
                <JobActionIcon name="vacancies" />
              </dt>
              <dd>
                <div className={styles.categoryGrid}>
                  {coreCategoryVacancies.map(({ category, count }) => (
                    <div key={category} className={styles.categoryCell}>
                      <span className={styles.categoryLabel}>{category}</span>
                      <strong className={styles.categoryCount}>
                        {count.toLocaleString('en-IN')}
                      </strong>
                    </div>
                  ))}
                </div>
                <a href="#vacancies-pay">See breakdown</a>
              </dd>
            </div>
          ) : null}
          <SummaryTile
            label="Age limit"
            icon="calendar"
            value={baseAge ?? 'See notice'}
            note={ageAsOn ? `As of ${ageAsOn}` : null}
            link={{
              href: '#age',
              label:
                relaxations.length || ageRules.length
                  ? 'Age relaxations'
                  : 'Age details',
            }}
          />
          <SummaryTile
            label="Application fee"
            compactLabel="App. fee"
            icon="fee"
            compactValues={
              feeRules.length
                ? feeRules
                    .slice(0, 2)
                    .map((rule) =>
                      rule.amount === 0
                        ? formatCurrency(0, rule.currency)
                        : formatFee(rule),
                    )
                : undefined
            }
            categories={feeRules
              .slice(0, 2)
              .map((rule) => rule.categories?.join(', '))}
            value={
              feeRules.length
                ? feeRules.slice(0, 2).map(formatFee)
                : 'See notice'
            }
            link={hasFees ? { href: '#fees', label: 'See fee details' } : null}
          />
        </dl>
        {!deadline ? (
          <p className={styles.unavailable}>
            Deadline unavailable. Check the recruitment notice before applying.{' '}
            <RecruitmentNoticeLink
              source={source}
              reviewedDetails={reviewed}
              previewOnly={previewOnly}
            />
          </p>
        ) : null}
        {applicationLinks ? (
          <div className={styles.heroApplicationLinks}>{applicationLinks}</div>
        ) : null}
      </header>

      <JobSectionNav sections={navSections} contentId={contentId} />

      <div className={styles.grid}>
        <div className={styles.sidebar}>
          <aside className={styles.applyPanel} aria-label="Application links">
            {deadline ? (
              <div
                className={styles.applyDeadline}
                data-deadline-urgency={deadlineUrgency.tier}
              >
                {timeRemaining ? (
                  <>
                    <span className={styles.panelLabel}>Time remaining</span>
                    <strong>{timeRemaining}</strong>
                    {deadlineUrgency.progressPercent !== null ? (
                      <div
                        className={styles.deadlineBar}
                        role="progressbar"
                        aria-label="Application time remaining"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={deadlineUrgency.progressPercent}
                      >
                        <span
                          className={styles.deadlineFill}
                          style={{
                            width: `${deadlineUrgency.progressPercent}%`,
                          }}
                        />
                      </div>
                    ) : null}
                  </>
                ) : null}
                <p>
                  {isClosed
                    ? `Applications closed on ${deadline}`
                    : `Last date ${deadline}`}
                </p>
              </div>
            ) : (
              <p className={styles.unavailable}>
                Deadline unavailable. Check the recruitment notice before
                applying.{' '}
                <RecruitmentNoticeLink
                  source={source}
                  reviewedDetails={reviewed}
                  previewOnly={previewOnly}
                />
              </p>
            )}

            {applicationLinks ?? (
              <p className={styles.unavailable}>
                Application and notice links are unavailable for this post.
              </p>
            )}

            <nav className={styles.panelActions} aria-label="Job actions">
              {jobActions}
            </nav>
            <CommunityPrompt placement="job-detail" variant="stacked" />
            <p className="small muted">
              Read the full notice before applying. Eligibility is verified by
              the recruiting organization.
            </p>
            {job.designReview ? (
              <p className="small muted">
                This is a fictional design-review notice. No application is
                submitted from this preview.
              </p>
            ) : null}
          </aside>
          {quickFacts.length ? (
            <aside
              className={`${styles.card} ${styles.quickFacts}`}
              aria-labelledby="job-at-a-glance-heading"
            >
              <h2 id="job-at-a-glance-heading">Job at a Glance</h2>
              <dl className={styles.factList}>
                {quickFacts.map(({ label, value }) => (
                  <Fact key={label} label={label}>
                    {value}
                  </Fact>
                ))}
              </dl>
            </aside>
          ) : null}
          <AdPlacementPreview
            placement="sidebar"
            hasQuickFacts={quickFacts.length > 0}
            slotId={adSlotId}
          />
        </div>

        <div id={contentId} className={styles.sections}>
          <section
            id="qualification"
            className={`${styles.card} ${styles.overview}`}
          >
            <div className={styles.overviewHeader}>
              <h2>
                <span className={styles.overviewWideTitle}>
                  Minimum qualification
                </span>
                <span className={styles.overviewCompactTitle}>Overview</span>
              </h2>
              <a href="#eligibility">Full eligibility</a>
            </div>
            <p className={styles.overviewLabel}>Minimum qualification</p>
            {(() => {
              if (roleQualifications.length > 1) {
                return (
                  <>
                    <p className="small muted">Qualification varies by role</p>
                    <ul className={styles.qualificationRows}>
                      {roleQualifications.slice(0, 3).map(({ lead, body }) => (
                        <li key={lead}>
                          <strong>{lead}</strong>
                          <span>{body}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="small">
                      <a href="#role-qualifications">
                        See all role requirements
                      </a>
                    </p>
                  </>
                );
              }

              const qualificationPoints = splitQualificationPoints(
                educationRequired,
                { splitSemicolons: true },
              );
              const optionText = educationOptions
                .map((o) =>
                  [o.qualification, o.subject_requirement, o.conditions]
                    .filter(Boolean)
                    .join(' '),
                )
                .join(' ')
                .toLowerCase();
              const extraPoints = educationOptions.length
                ? qualificationPoints.filter((point) => {
                    const normalized = point.toLowerCase();
                    if (
                      normalized.includes('domicile') &&
                      optionText.includes('domicile')
                    ) {
                      return false;
                    }
                    const head = normalized.slice(0, 24).trim();
                    return head.length < 8 || !optionText.includes(head);
                  })
                : qualificationPoints;

              const renderPoints = (points: string[], className: string) => (
                <QualificationPoints
                  points={points}
                  singleClassName={className}
                  listClassName={styles.introList}
                />
              );

              if (educationOptions.length) {
                const firstOption = educationOptions[0];
                const preview =
                  firstOption.qualification ||
                  (firstOption.minimum_level
                    ? formatEducationLevel(firstOption.minimum_level)
                    : firstOption.conditions);
                return (
                  <details className={styles.qualificationDisclosure}>
                    <summary>
                      <span className={styles.qualificationPreview}>
                        {preview}…
                      </span>
                      <span className={styles.qualificationReadMore}>
                        Read more
                      </span>
                      <span className={styles.qualificationShowLess}>
                        Show less
                      </span>
                    </summary>
                    <div className={styles.routes}>
                      {educationOptions.map((option, index) => (
                        <div
                          className={styles.route}
                          key={`${option.qualification ?? option.minimum_level}-${index}`}
                        >
                          {index > 0 ? <p className={styles.or}>OR</p> : null}
                          <h3>
                            {option.qualification ?? option.minimum_level}
                          </h3>
                          <dl>
                            {option.minimum_level ? (
                              <Fact label="Minimum level">
                                {formatEducationLevel(option.minimum_level)}
                              </Fact>
                            ) : null}
                            {option.minimum_marks_percent != null ? (
                              <Fact label="Minimum marks">
                                {option.minimum_marks_percent}%
                              </Fact>
                            ) : null}
                            {option.subject_requirement ? (
                              <Fact label="Subject">
                                {option.subject_requirement}
                              </Fact>
                            ) : null}
                          </dl>
                          {option.conditions ? (
                            <p className={styles.conditions}>
                              {option.conditions}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    {renderPoints(extraPoints, styles.extraIntro)}
                  </details>
                );
              }

              if (
                qualificationPoints.length ||
                minEducationLevel ||
                minMarksPercent != null
              ) {
                return (
                  <>
                    {renderPoints(qualificationPoints, styles.intro)}
                    {(minEducationLevel || minMarksPercent != null) && (
                      <dl className={styles.factList}>
                        {minEducationLevel ? (
                          <Fact label="Minimum level">
                            {formatEducationLevel(minEducationLevel)}
                          </Fact>
                        ) : null}
                        {minMarksPercent != null ? (
                          <Fact label="Minimum marks">{minMarksPercent}%</Fact>
                        ) : null}
                      </dl>
                    )}
                  </>
                );
              }

              return (
                <Unavailable
                  source={source}
                  reviewedDetails={reviewed}
                  previewOnly={previewOnly}
                >
                  Qualification details unavailable here. Verify in the
                  recruitment notice.
                </Unavailable>
              );
            })()}
            {formattedPay || payLevel || employmentType ? (
              <dl className={styles.overviewFacts}>
                {formattedPay || payLevel ? (
                  <Fact label={formattedPay ? 'Pay scale' : 'Pay level'}>
                    {formattedPay ?? payLevel}
                  </Fact>
                ) : null}
                {employmentType ? (
                  <Fact label="Appointment type">{employmentType}</Fact>
                ) : null}
              </dl>
            ) : null}
          </section>

          {recommendation || studyResourcesSlot || job.studyBooks?.length ? (
            <section
              id="study-resources"
              className={styles.card}
              aria-labelledby="study-resources-heading"
            >
              <h2 id="study-resources-heading">Recommended study resources</h2>
              {studyResourcesSlot ??
                (job.studyBooks?.length ? (
                  <StudyBooks books={job.studyBooks} />
                ) : (
                  <AffiliateRecommendationCard
                    recommendation={recommendation}
                    pagePath={jobPath(job.id, job.slug)}
                    pageType="job"
                    embedded
                    hideHeading
                  />
                ))}
            </section>
          ) : null}

          {hasDates || hasFees ? (
            <section id="dates-fees" className={styles.card}>
              <h2>Dates &amp; fees</h2>
              <div className={styles.datesFees}>
                {hasDates ? (
                  <div id="important-dates">
                    <h3>Key dates</h3>
                    <dl className={styles.factList}>
                      {officialPostedDate ? (
                        <Fact label="Official notice posted">
                          {officialPostedDate}
                        </Fact>
                      ) : null}
                      {appStartDate ? (
                        <Fact label="Application opens">{appStartDate}</Fact>
                      ) : null}
                      {deadline ? (
                        <Fact
                          label={
                            hasSharedDeadline
                              ? 'Application & fee deadline'
                              : 'Application deadline'
                          }
                        >
                          {deadline}
                        </Fact>
                      ) : null}
                      {examDates.length ? (
                        <Fact label="Exam / interview dates">
                          {examDates.join('; ')}
                        </Fact>
                      ) : null}
                    </dl>
                  </div>
                ) : null}
                {hasFees ? (
                  <div id="fees">
                    <h3>Fee &amp; exemption rules</h3>
                    {feeRules.length ? (
                      <dl className={styles.factList}>
                        {feeRules.map((rule, idx) => {
                          const catLabel =
                            rule.categories && rule.categories.length > 0
                              ? rule.categories.join(', ')
                              : 'Category unspecified — verify in notice';
                          return (
                            <div key={idx} className={styles.fact}>
                              <dt>{catLabel}</dt>
                              <dd>
                                <strong>{formatFee(rule)}</strong>
                              </dd>
                              {rule.conditions ? (
                                <dd className={styles.conditionDetail}>
                                  {rule.conditions}
                                </dd>
                              ) : null}
                            </div>
                          );
                        })}
                      </dl>
                    ) : null}
                    {separateFeeDeadline ? (
                      <p className="small muted">
                        Fee payment deadline: {separateFeeDeadline}. Verify
                        payment methods in the recruitment notice.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          <section id="eligibility" className={styles.card}>
            <h2>Eligibility &amp; documents</h2>
            <div className={styles.accordions}>
              {roleQualifications.length > 1 ? (
                <DetailAccordion
                  id="role-qualifications"
                  title="Qualifications by role"
                >
                  <ul className={styles.qualificationRows}>
                    {roleQualifications.map(({ lead, body }) => (
                      <li key={lead}>
                        <strong>{lead}</strong>
                        <span>{body}</span>
                      </li>
                    ))}
                  </ul>
                </DetailAccordion>
              ) : null}
              <DetailAccordion id="age" title="Age limit & relaxations">
                {baseAge ? (
                  <p className={styles.intro}>
                    Base age: <strong>{baseAge}</strong>
                  </p>
                ) : null}
                {(minAge == null) !== (maxAge == null) ? (
                  <p className={styles.unavailable}>
                    {minAge == null ? 'Minimum' : 'Maximum'} age unavailable
                    here. Verify in the recruitment notice.
                  </p>
                ) : null}
                {ageAsOn ? (
                  <p className="small muted">Age calculated as on {ageAsOn}.</p>
                ) : null}
                {ageRules.length ? (
                  <div className={styles.ageGroups}>
                    <h3>Age groups</h3>
                    <dl className={styles.factList}>
                      {ageRules.map((rule, index) => (
                        <Fact
                          key={`${rule.category ?? rule.gender}-${index}`}
                          label={
                            rule.category ?? rule.gender ?? 'Applicant group'
                          }
                        >
                          <strong>
                            {ageRange(rule.min_age, rule.max_age) ??
                              'See notice'}
                          </strong>
                          {rule.relaxation_years != null
                            ? ` · ${rule.relaxation_years} year relaxation`
                            : ''}
                          {rule.conditions ? (
                            <span className={styles.conditionDetail}>
                              {rule.conditions}
                            </span>
                          ) : null}
                        </Fact>
                      ))}
                    </dl>
                  </div>
                ) : !baseAge ? (
                  <Unavailable
                    source={source}
                    reviewedDetails={reviewed}
                    previewOnly={previewOnly}
                  >
                    Age requirements unavailable here. Verify in the recruitment
                    notice.
                  </Unavailable>
                ) : null}
                {(job.categoryRelaxationApplies ??
                  reviewed?.category_relaxation_applies) &&
                relaxations.length ? (
                  <div className={styles.relaxations}>
                    <h3>Category relaxations</h3>
                    <dl className={styles.factList}>
                      {relaxations.map(([category, years]) => (
                        <Fact key={category} label={category}>
                          {years} years
                        </Fact>
                      ))}
                    </dl>
                  </div>
                ) : null}
                {rules?.relaxation_combination_rule ? (
                  <p className="notice">{rules.relaxation_combination_rule}</p>
                ) : null}
                <p className="small muted">
                  <RecruitmentNoticeLink
                    source={source}
                    reviewedDetails={reviewed}
                    previewOnly={previewOnly}
                  />
                </p>
              </DetailAccordion>

              {hasVacanciesPay ? (
                <DetailAccordion id="vacancies-pay" title="Vacancies and pay">
                  <dl className={styles.factList}>
                    {vacancies != null ? (
                      <Fact label="Total vacancies">{vacancies}</Fact>
                    ) : null}
                    {employmentType ? (
                      <Fact label="Employment type">{employmentType}</Fact>
                    ) : null}
                    {postGroup ? (
                      <Fact label="Post group">{postGroup}</Fact>
                    ) : null}
                    {payLevel ? (
                      <Fact label="Pay level">{payLevel}</Fact>
                    ) : null}
                    {formattedPay ? (
                      <Fact label="Salary">
                        <strong>{formattedPay}</strong>
                        {payConditions ? (
                          <span className={styles.conditionDetail}>
                            {payConditions}
                          </span>
                        ) : null}
                      </Fact>
                    ) : payConditions ? (
                      <Fact label="Salary conditions">{payConditions}</Fact>
                    ) : null}
                    {locations.length ? (
                      <Fact label="Locations">{locations.join(', ')}</Fact>
                    ) : null}
                  </dl>
                  {breakdown.length ? (
                    <div className={styles.vacancyBreakdown}>
                      <h3>Vacancy breakdown</h3>
                      <div className={styles.breakdownGrid}>
                        {breakdown.map((item, idx) => {
                          const label =
                            [item.category, item.region_or_organisation]
                              .filter(Boolean)
                              .join(' · ') || 'Unspecified';
                          return (
                            <span key={idx} className={styles.breakdownItem}>
                              {label}: <strong>{item.count}</strong>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </DetailAccordion>
              ) : null}

              {hasApplicantRequirements ? (
                <DetailAccordion
                  id="applicant-requirements"
                  title="Applicant requirements"
                >
                  <dl className={styles.factList}>
                    {rules?.gender_requirement ? (
                      <Fact label="Gender">{rules.gender_requirement}</Fact>
                    ) : null}
                    {rules?.category_requirement?.length ? (
                      <Fact label="Categories">
                        {rules.category_requirement.join(', ')}
                      </Fact>
                    ) : null}
                    {nationality ? (
                      <Fact label="Nationality">{nationality}</Fact>
                    ) : null}
                  </dl>
                </DetailAccordion>
              ) : null}

              {experienceRules.length ? (
                <DetailAccordion id="experience" title="Work experience">
                  <dl className={styles.factList}>
                    {experienceRules.map((rule, idx) => (
                      <Fact
                        key={idx}
                        label={
                          experienceRules.length > 1
                            ? `Requirement ${idx + 1}`
                            : 'Experience'
                        }
                      >
                        <strong>{formatExperience(rule)}</strong>
                        {rule.conditions ? (
                          <span className={styles.conditionDetail}>
                            {rule.conditions}
                          </span>
                        ) : null}
                      </Fact>
                    ))}
                  </dl>
                </DetailAccordion>
              ) : null}

              {hasAdditional ? (
                <DetailAccordion
                  id="additional-requirements"
                  title="Additional requirements"
                >
                  {languageRequirements.length ? (
                    <dl className={styles.factList}>
                      <Fact label="Languages">
                        {languageRequirements.join(', ')}
                      </Fact>
                    </dl>
                  ) : null}
                  {otherRequirements.length ? (
                    <div className={styles.otherRequirements}>
                      <h3>Other requirements</h3>
                      <ul className={styles.bulletList}>
                        {otherRequirements.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </DetailAccordion>
              ) : null}

              {selectionProcess.length ? (
                <DetailAccordion id="selection" title="Selection process">
                  <ol className={styles.stepList}>
                    {selectionProcess.map((step, index) => (
                      <li key={index}>{step}</li>
                    ))}
                  </ol>
                </DetailAccordion>
              ) : null}

              {applicationSteps.length ? (
                <DetailAccordion id="how-to-apply" title="How to apply">
                  <ol className={styles.stepList}>
                    {applicationSteps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                </DetailAccordion>
              ) : null}

              {documentsRequired.length ? (
                <DetailAccordion id="documents" title="Required documents">
                  <ul className={styles.bulletList}>
                    {documentsRequired.map((doc, idx) => (
                      <li key={idx}>{doc}</li>
                    ))}
                  </ul>
                </DetailAccordion>
              ) : null}
            </div>
          </section>

          <AdPlacementPreview
            placement="inline"
            hasQuickFacts={quickFacts.length > 0}
            slotId={adSlotId}
          />

          {examUpdatesSlot ?? (
            <JobExamUpdatesSection examUpdates={examUpdates} />
          )}

          {hasExamPrep ? (
            <section
              id="exam-prep"
              className={styles.card}
              aria-labelledby="exam-prep-heading"
            >
              <h2 id="exam-prep-heading">Exam preparation</h2>
              <div className={styles.accordions}>
                {officialSyllabus.length ? (
                  <DetailAccordion
                    id="syllabus"
                    title="Syllabus &amp; exam pattern"
                  >
                    <dl className={styles.factList}>
                      {officialSyllabus.map((entry, idx) => {
                        const label = [entry.stage, entry.subject]
                          .filter(Boolean)
                          .join(' · ');
                        const topics =
                          entry.topics?.filter(
                            (t): t is string =>
                              typeof t === 'string' && Boolean(t.trim()),
                          ) ?? [];
                        return (
                          <Fact key={idx} label={label || `Section ${idx + 1}`}>
                            {entry.marks ? (
                              <strong>{entry.marks}</strong>
                            ) : null}
                            {topics.length ? (
                              <span className={styles.conditionDetail}>
                                {topics.join(' · ')}
                              </span>
                            ) : null}
                          </Fact>
                        );
                      })}
                    </dl>
                  </DetailAccordion>
                ) : null}

                {papers.length ? (
                  <DetailAccordion
                    id="previous-year-papers"
                    title="Previous year papers"
                  >
                    <JobPapersCard papers={papers} examKey={job.examKey} />
                  </DetailAccordion>
                ) : null}

                <HistoricalCutoffsCard items={historicalCutoffs} />

                {youtubeResources.length ? (
                  <a href="#videos">Watch prep videos</a>
                ) : null}
              </div>
            </section>
          ) : null}

          {youtubeResources.length ? (
            <DetailAccordion id="videos" title="Exam preparation videos">
              <YoutubePrepPlayer videos={youtubeResources} />
            </DetailAccordion>
          ) : null}

          {similarJobsSlot ?? <SimilarJobsSectionShelf jobs={similarJobs} />}

          <section id="prepare-tools" className={styles.card}>
            <h2>Form &amp; typing tools</h2>
            <p className="small muted">
              Resize photos or PDFs to portal limits and practice typing skills
              — files stay on your device.
            </p>
            <div className={styles.toolRows}>
              <Link href="/tools/prepare-file" prefetch={false}>
                Resize photo, signature &amp; PDF{' '}
                <span aria-hidden="true">›</span>
              </Link>
              <Link href="/typing">
                Typing practice <span aria-hidden="true">›</span>
              </Link>
              <Link href="/typing/exam">
                Typing exam simulation <span aria-hidden="true">›</span>
              </Link>
            </div>
          </section>

          {extraOfficialLink ? (
            <section id="links" className={styles.card}>
              <h2>Official links</h2>
              <ExternalLink href={extraOfficialLink} icon="external">
                Official exam page
              </ExternalLink>
            </section>
          ) : null}
          {adSlotId || process.env.NODE_ENV !== 'production' ? (
            <AdPlacementPreview
              placement="bottom"
              hasQuickFacts={quickFacts.length > 0}
            />
          ) : null}
          {source?.fetchedAt ? (
            <p className="small muted">
              Collected {source.fetchedAt}. Collection date is not a
              verification date.
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
