import type { Metadata } from 'next';
import {
  homeCommunityPromptIndex,
  homeStudyResourceSlots,
} from '../../frontend/home-view';
import { planExamUpdatesAdPreview } from '../jobs/ad-placement-preview-plan';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  publicPageMetadata,
  trustedPublicOrigin,
} from '../jobs/job-sharing';
import type { AffiliateRecommendationItem } from '../papers/papers-data';

export type ExamUpdateKind = 'RESULT' | 'ADMIT_CARD' | 'CITY_DETAILS';
export type ExamUpdateScope =
  'RECRUITMENT_WIDE' | 'POST_SCOPED' | 'LIMITED_OR_UNRESOLVED';
export type ExamUpdateStatus = 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED';
export type ExamUpdateListFilter = 'RESULTS' | 'ADMIT_CARDS';
export type ExamUpdatesTabValue = 'results' | 'admit-cards';

export interface ExamUpdatesTab {
  value: ExamUpdatesTabValue;
  label: string;
  kind: ExamUpdateListFilter;
}

export const EXAM_UPDATE_TABS: readonly ExamUpdatesTab[] = [
  { value: 'results', label: 'Results', kind: 'RESULTS' },
  { value: 'admit-cards', label: 'Admit Cards', kind: 'ADMIT_CARDS' },
];

export const MAX_EXAM_UPDATES_PAGE = 10000;

export function examUpdatesTabHref(
  tab: Pick<ExamUpdatesTab, 'value'>,
  q: string,
  page = 1,
): string {
  const params = new URLSearchParams();
  params.set('tab', tab.value);
  if (q) params.set('q', q);
  if (page > 1) params.set('page', String(page));
  return `/exam-updates?${params.toString()}`;
}

export function planExamUpdatesFeed(
  items: ReadonlyArray<{
    id: string;
    studyResource?: AffiliateRecommendationItem | null;
  }>,
  trendingResources: readonly AffiliateRecommendationItem[] | undefined,
  pageType: 'result' | 'admit-card',
) {
  return {
    communityIndex: homeCommunityPromptIndex(
      items.length,
      pageType === 'result' ? 1 : 2,
    ),
    studyResources: homeStudyResourceSlots(items, trendingResources),
    adPlan: planExamUpdatesAdPreview(items.length),
  };
}

export interface ExamUpdatesPagination {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}
export type Availability =
  | 'AVAILABLE'
  | 'EXPECTED'
  | 'NOT_YET_AVAILABLE'
  | 'UNAVAILABLE'
  | 'EXPIRED'
  | 'UNKNOWN';

export interface ExamUpdateRecruitment {
  id?: string;
  identityKey?: string;
  issuerKey?: string;
  title: string;
  cycleLabel: string;
  advertisementNumber?: string | null;
  officialNotificationUrl?: string | null;
}

export interface ExamUpdateSummary {
  id: string;
  slug: string;
  kind: ExamUpdateKind;
  scope: ExamUpdateScope;
  stage: string | null;
  nextStage?: string;
  title: string;
  seoTitle?: string | null;
  summary: string;
  officialNoticeUrl: string;
  officialPublishedAt: string | null;
  verifiedAt: string | null;
  status: ExamUpdateStatus;
  publishedAt: string | null;
  supersedesUpdateId?: string | null;
  recruitment: ExamUpdateRecruitment;
}

export interface RelatedJob {
  id: string;
  slug: string | null;
  postName: string;
  organization: string | null;
  publishedAt: string | null;
  reviewedDetails?: { display_title?: string };
}

export interface ExamUpdateDetail extends ExamUpdateSummary {
  recruitmentId?: string;
  supersedesUpdateId?: string | null;
  details?: unknown;
  createdAt?: string;
  updatedAt?: string;
  relatedJobs: RelatedJob[];
  relatedUpdates?: ExamUpdateSummary[];
}

export interface AdmitCardDetails {
  availability: Availability | null;
  portalUrl: string | null;
  releaseRule: string | null;
  schedule: string | null;
  requiredDocuments: string[];
  reportingInstructions: string | null;
  officialHelpUrl: string | null;
  instructions: string | null;
  notes: string | null;
}

export interface ResultListEntry {
  label: string;
  url: string;
  postId: string | null;
  region: string | null;
}

export interface ResultDetails {
  listType: string | null;
  lists: ResultListEntry[];
  scorecardUrl: string | null;
  scorecardOpens: string | null;
  scorecardCloses: string | null;
  portalUrl: string | null;
  nextStage: string | null;
  nextStepDeadline: string | null;
  provisionalConditions: string[];
  cutoffUrl: string | null;
  cutoff: string | number | null;
  nextSteps: string[] | null;
  notes: string | null;
}

const SLUG_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidExamUpdateSlug(value: string): boolean {
  return value.length > 0 && value.length <= 128 && SLUG_SEGMENT_RE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function isRecruitment(value: unknown): value is ExamUpdateRecruitment {
  return (
    isRecord(value) &&
    typeof value.title === 'string' &&
    typeof value.cycleLabel === 'string'
  );
}

function isSummary(value: unknown): value is ExamUpdateSummary {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.slug === 'string' &&
    typeof value.title === 'string' &&
    typeof value.kind === 'string' &&
    typeof value.summary === 'string' &&
    typeof value.officialNoticeUrl === 'string' &&
    isRecruitment(value.recruitment)
  );
}

function isRelatedJob(value: unknown): value is RelatedJob {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.postName === 'string'
  );
}

function isDetail(value: unknown): value is ExamUpdateDetail {
  if (!isRecord(value) || !isSummary(value)) return false;
  return Array.isArray(value.relatedJobs);
}

function availability(value: unknown): Availability | null {
  return value === 'AVAILABLE' ||
    value === 'EXPECTED' ||
    value === 'NOT_YET_AVAILABLE' ||
    value === 'UNAVAILABLE' ||
    value === 'EXPIRED' ||
    value === 'UNKNOWN'
    ? value
    : null;
}

function textItems(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(text).filter((item): item is string => item !== null)
    : [];
}

function formatSchedule(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const dates = textItems(value.dates)
    .map(formatExamUpdateDate)
    .filter(Boolean);
  if (dates.length) return dates.join(', ');
  const start = formatExamUpdateDate(text(value.startDate));
  const end = formatExamUpdateDate(text(value.endDate));
  return start && end ? `${start} to ${end}` : null;
}

export function parseAdmitCardDetails(raw: unknown): AdmitCardDetails | null {
  if (!isRecord(raw)) return null;
  return {
    availability: availability(raw.availability),
    portalUrl: httpUrl(raw.portalUrl),
    releaseRule: text(raw.releaseRule),
    schedule: formatSchedule(raw.examSchedule) ?? text(raw.schedule),
    requiredDocuments: textItems(raw.requiredDocuments),
    reportingInstructions: text(raw.reportingInstructions),
    officialHelpUrl: httpUrl(raw.officialHelpUrl),
    instructions: text(raw.instructions),
    notes: text(raw.notes),
  };
}

export function parseResultDetails(raw: unknown): ResultDetails | null {
  if (!isRecord(raw)) return null;
  const lists: ResultListEntry[] = [];
  if (Array.isArray(raw.lists)) {
    for (const entry of raw.lists) {
      if (!isRecord(entry)) continue;
      const label = text(entry.label);
      const url = httpUrl(entry.url);
      if (!label || !url) continue;
      lists.push({
        label,
        url,
        postId: text(entry.postId),
        region: text(entry.region),
      });
    }
  }
  const cutoff =
    typeof raw.cutoff === 'number' && Number.isFinite(raw.cutoff)
      ? raw.cutoff
      : text(raw.cutoff);
  const singleStep = text(raw.nextSteps);
  const nextSteps = Array.isArray(raw.nextSteps)
    ? raw.nextSteps.filter(
        (step): step is string =>
          typeof step === 'string' && Boolean(step.trim()),
      )
    : singleStep
      ? [singleStep]
      : null;
  const scorecard = isRecord(raw.scorecard) ? raw.scorecard : {};
  return {
    listType: text(raw.listType),
    lists,
    scorecardUrl: httpUrl(scorecard.url) ?? httpUrl(raw.scorecardUrl),
    scorecardOpens: formatExamUpdateDate(text(scorecard.opensAt)),
    scorecardCloses: formatExamUpdateDate(text(scorecard.closesAt)),
    portalUrl: httpUrl(raw.portalUrl),
    nextStage: text(raw.nextStage),
    nextStepDeadline: formatExamUpdateDate(text(raw.nextStepDeadline)),
    provisionalConditions: textItems(raw.provisionalConditions),
    cutoffUrl: httpUrl(raw.cutoffUrl),
    cutoff,
    nextSteps,
    notes: text(raw.notes),
  };
}

export function examUpdateKindLabel(kind: ExamUpdateKind): string {
  if (kind === 'RESULT') return 'Result';
  if (kind === 'ADMIT_CARD') return 'Admit card';
  return 'City details';
}

const KNOWN_STAGE_LABELS: Record<string, string> = {
  FINAL_RESULT: 'Final result',
  SELECT_PANEL: 'Select panel',
  RESERVE_LIST: 'Reserve list',
  MERIT_LIST: 'Merit list',
  SHORTLIST: 'Shortlist',
  DOCUMENT_VERIFICATION: 'Document verification',
  SKILL_TEST: 'Skill test',
  TIER_1: 'Tier 1',
  TIER_2: 'Tier 2',
  TIER_3: 'Tier 3',
  PHASE_I: 'Phase I',
  PHASE_II: 'Phase II',
  PHASE_III: 'Phase III',
  PRELIMS: 'Prelims',
  MAINS: 'Mains',
  INTERVIEW: 'Interview',
  CBT: 'CBT',
  PET_PST: 'PET / PST',
};

export function examUpdateStageLabel(
  stage: string | null | undefined,
): string | null {
  const cleaned = stage?.trim();
  if (!cleaned) return null;
  const normalized = cleaned.toUpperCase().replace(/[\s-]+/g, '_');
  if (KNOWN_STAGE_LABELS[normalized]) return KNOWN_STAGE_LABELS[normalized];
  if (/^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(cleaned)) {
    const words = cleaned.toLowerCase().replace(/_/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return cleaned;
}

export interface ExamUpdatePublicationDate {
  text: string;
  source: 'official' | 'hodivo';
}

export function examUpdatePublicationDate(
  update: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
): ExamUpdatePublicationDate | null {
  const official = formatExamUpdateDate(update.officialPublishedAt);
  if (official) return { text: official, source: 'official' };
  const added = formatExamUpdateDate(update.publishedAt);
  if (added) return { text: `Added to Hodivo · ${added}`, source: 'hodivo' };
  return null;
}

export function examUpdateStatusLabel(status: ExamUpdateStatus): string {
  if (status === 'PUBLISHED') return 'Published';
  if (status === 'IN_REVIEW') return 'In review';
  return 'Draft';
}

export function examUpdateScopeLabel(scope: ExamUpdateScope): string {
  if (scope === 'RECRUITMENT_WIDE') return 'Recruitment-wide';
  if (scope === 'POST_SCOPED') return 'Post-specific';
  return 'Limited or unresolved';
}

export function formatExamUpdateDate(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function availabilityLabel(value: Availability | null): string {
  if (value === 'AVAILABLE') return 'Available';
  if (value === 'EXPECTED') return 'Expected';
  if (value === 'NOT_YET_AVAILABLE') return 'Not yet available';
  if (value === 'UNAVAILABLE') return 'Unavailable';
  if (value === 'EXPIRED') return 'Expired';
  if (value === 'UNKNOWN') return 'Unknown';
  return 'Not specified';
}

function backendBaseUrl(): string {
  return process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
}

function parsePagination(value: unknown): ExamUpdatesPagination | undefined {
  if (!isRecord(value)) return undefined;
  const { page, pageSize, totalItems, totalPages } = value;
  if (
    typeof page === 'number' &&
    Number.isInteger(page) &&
    page >= 1 &&
    typeof pageSize === 'number' &&
    Number.isInteger(pageSize) &&
    pageSize >= 1 &&
    typeof totalItems === 'number' &&
    Number.isInteger(totalItems) &&
    totalItems >= 0 &&
    typeof totalPages === 'number' &&
    Number.isInteger(totalPages) &&
    totalPages >= 0
  ) {
    return { page, pageSize, totalItems, totalPages };
  }
  return undefined;
}

export async function fetchExamUpdates(
  options: {
    kind?: ExamUpdateListFilter;
    q?: string;
    limit?: number;
    cursor?: string;
    page?: number;
    includeArchived?: boolean;
    signal?: AbortSignal;
  } = {},
  fetchImpl: typeof fetch = fetch,
  baseUrl = backendBaseUrl(),
): Promise<
  | {
      items: ExamUpdateSummary[];
      nextCursor: string | null;
      pagination?: ExamUpdatesPagination;
    }
  | undefined
> {
  const params = new URLSearchParams();
  if (options.kind) params.set('kind', options.kind);
  const query = options.q?.trim();
  if (query) params.set('q', query);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.page) params.set('page', String(options.page));
  if (options.includeArchived) params.set('includeArchived', 'true');
  const suffix = params.toString();
  try {
    const response = await fetchImpl(
      `${baseUrl}/api/exam-updates${suffix ? `?${suffix}` : ''}`,
      { next: { revalidate: 300 }, signal: options.signal },
    );
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.items)) return undefined;
    // An unusable cursor would silently cut the sitemap's archive short.
    if (
      options.includeArchived &&
      body.nextCursor !== null &&
      (typeof body.nextCursor !== 'string' || !body.nextCursor.trim())
    )
      return undefined;
    const pagination = parsePagination(body.pagination);
    return {
      items: body.items.filter(isSummary),
      nextCursor: typeof body.nextCursor === 'string' ? body.nextCursor : null,
      ...(pagination ? { pagination } : {}),
    };
  } catch {
    return undefined;
  }
}

export type ExamUpdatesPageResult =
  | {
      status: 'ok';
      items: ExamUpdateSummary[];
      nextCursor: string | null;
      pagination?: ExamUpdatesPagination;
    }
  | { status: 'not_found' }
  | { status: 'unavailable' };

export async function resolveExamUpdatesPage(
  options: {
    kind: ExamUpdateListFilter;
    q?: string;
    page: number;
    includeArchived?: boolean;
    signal?: AbortSignal;
  },
  fetchImpl: typeof fetch = fetch,
  baseUrl = backendBaseUrl(),
): Promise<ExamUpdatesPageResult> {
  const first = await fetchExamUpdates(
    {
      kind: options.kind,
      q: options.q,
      page: options.page,
      includeArchived: options.includeArchived ?? true,
      signal: options.signal,
    },
    fetchImpl,
    baseUrl,
  );
  if (!first) return { status: 'unavailable' };

  if (first.pagination) {
    if (
      options.page > 1 &&
      (first.pagination.page !== options.page ||
        options.page > first.pagination.totalPages ||
        first.items.length === 0)
    ) {
      return { status: 'not_found' };
    }
    return {
      status: 'ok',
      items: first.items,
      nextCursor: first.nextCursor,
      pagination: first.pagination,
    };
  }

  // Older backend ignored `page`, so `first` is page 1 with `nextCursor`.
  if (options.page === 1) {
    return {
      status: 'ok',
      items: first.items,
      nextCursor: first.nextCursor,
    };
  }

  let current = first;
  for (let currentPage = 2; currentPage <= options.page; currentPage += 1) {
    if (!current.nextCursor || current.items.length === 0) {
      return { status: 'not_found' };
    }
    const next = await fetchExamUpdates(
      {
        kind: options.kind,
        q: options.q,
        cursor: current.nextCursor,
        includeArchived: options.includeArchived ?? true,
        signal: options.signal,
      },
      fetchImpl,
      baseUrl,
    );
    if (!next) return { status: 'unavailable' };
    if (next.items.length === 0) return { status: 'not_found' };
    if (next.nextCursor === current.nextCursor) {
      return { status: 'unavailable' };
    }
    current = next;
  }

  return {
    status: 'ok',
    items: current.items,
    nextCursor: current.nextCursor,
  };
}

export async function fetchExamUpdateDetail(
  slug: string,
): Promise<ExamUpdateDetail | null | undefined> {
  if (!isValidExamUpdateSlug(slug)) return null;
  try {
    const response = await fetch(
      `${backendBaseUrl()}/api/exam-updates/${encodeURIComponent(slug)}`,
      { next: { revalidate: 28800 } },
    );
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    if (!isDetail(body)) return undefined;
    return {
      ...body,
      relatedJobs: body.relatedJobs.filter(isRelatedJob),
      relatedUpdates: Array.isArray(body.relatedUpdates)
        ? body.relatedUpdates.filter(isSummary)
        : [],
    };
  } catch {
    return undefined;
  }
}

export async function fetchExamUpdatesForJob(
  jobSlug: string,
): Promise<ExamUpdateSummary[]> {
  if (!isValidExamUpdateSlug(jobSlug)) return [];
  try {
    const response = await fetch(
      `${backendBaseUrl()}/api/jobs/${encodeURIComponent(jobSlug)}/exam-updates`,
      { next: { revalidate: 3600 } },
    );
    if (!response.ok) return [];
    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.items)) return [];
    return body.items.filter(isSummary);
  } catch {
    return [];
  }
}

export function examUpdatesIndexMetadata(
  origin?: string,
  options: {
    tab?: ExamUpdatesTabValue;
    page?: number | null;
    q?: string;
    unavailable?: boolean;
    empty?: boolean;
  } = {},
): Metadata {
  const tab = options.tab === 'admit-cards' ? 'admit-cards' : 'results';
  const page = options.page === undefined ? 1 : options.page;
  const q = options.q?.trim() ?? '';
  const basePathname =
    tab === 'admit-cards' ? '/exam-updates?tab=admit-cards' : '/exam-updates';

  if (page === null || q || options.unavailable || options.empty) {
    return publicPageMetadata({
      title:
        tab === 'admit-cards'
          ? 'Admit Cards & Exam City Slips'
          : 'Exam Results & Admit Cards',
      description:
        'Waiting for your result or admit card? See Indian government recruitment updates with official links and dates.',
      pathname: basePathname,
      origin: origin ?? process.env.SITE_URL,
      robots: { index: false, follow: true },
    });
  }

  if (page > 1) {
    const label =
      tab === 'admit-cards' ? 'Admit Cards & Exam City Slips' : 'Exam Results';
    const subject =
      tab === 'admit-cards' ? 'admit cards and city slips' : 'results';
    return publicPageMetadata({
      title: `${label} — Page ${page}`,
      description: `Browse page ${page} of verified Indian government ${subject} with official links and dates on Hodivo.`,
      pathname: `/exam-updates?tab=${tab}&page=${page}`,
      origin: origin ?? process.env.SITE_URL,
    });
  }

  return publicPageMetadata({
    title:
      tab === 'admit-cards'
        ? 'Admit Cards & Exam City Slips'
        : 'Exam Results & Admit Cards',
    description:
      tab === 'admit-cards'
        ? 'Waiting for your admit card or exam city slip? See Indian government recruitment updates with official links and dates.'
        : 'Waiting for your result or admit card? See Indian government recruitment updates with official links and dates.',
    pathname: basePathname,
    origin: origin ?? process.env.SITE_URL,
  });
}

export function examUpdatesListingMetadata(
  origin: string | undefined,
  options: {
    tab: ExamUpdatesTabValue;
    page: number | null;
    q: string;
    listing?: ExamUpdatesPageResult;
  },
): Metadata {
  if (options.page === null || options.listing?.status === 'not_found') {
    return examUpdatesIndexMetadata(origin, {
      tab: options.tab,
      page: null,
      q: options.q,
    });
  }
  return examUpdatesIndexMetadata(origin, {
    tab: options.tab,
    page: options.page,
    q: options.q,
    unavailable: options.listing?.status === 'unavailable',
    empty:
      options.listing?.status === 'ok' && options.listing.items.length === 0,
  });
}

const SEVEN_DAYS_MS = 7 * 86_400_000;

function isWithinLastSevenDays(update: ExamUpdateDetail): boolean {
  const rawDate = update.officialPublishedAt ?? update.publishedAt;
  if (!rawDate) return false;
  const timestamp = Date.parse(rawDate);
  if (Number.isNaN(timestamp)) return false;
  const ageMs = Date.now() - timestamp;
  return ageMs >= -86_400_000 && ageMs <= SEVEN_DAYS_MS;
}

// No dateModified: updatedAt also moves on re-imports and replica sync, so it
// would claim changes that readers cannot see.
export function examUpdateArticleJsonLd(
  update: Pick<ExamUpdateSummary, 'slug' | 'title' | 'summary' | 'publishedAt'>,
  origin?: string,
): Record<string, unknown> {
  const base =
    trustedPublicOrigin(origin, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  const article: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: update.title,
    description: update.summary,
    mainEntityOfPage: new URL(`/exam-updates/${update.slug}`, base).href,
    author: { '@type': 'Organization', name: 'Hodivo', url: base },
    publisher: { '@type': 'Organization', name: 'Hodivo', url: base },
  };
  if (update.publishedAt) article.datePublished = update.publishedAt;
  return article;
}

export function examUpdateDetailMetadata(
  update: ExamUpdateDetail,
  origin?: string,
): Metadata {
  const maxTitleLength = 69 - ' | Hodivo'.length;
  const storedSeoTitle = update.seoTitle?.trim();
  const recruitmentTitle = update.recruitment.title.trim();
  const noticeTitle =
    update.title
      .trim()
      .replace(/\s+available on the commission website$/i, '') ||
    recruitmentTitle;
  const titleWithRecruitment =
    noticeTitle.toLowerCase() === recruitmentTitle.toLowerCase()
      ? noticeTitle
      : `${noticeTitle} — ${recruitmentTitle}`;
  let title = titleWithRecruitment;
  if (storedSeoTitle) {
    title = storedSeoTitle;
  } else if (title.length > maxTitleLength) {
    title = noticeTitle;
    if (
      isWithinLastSevenDays(update) &&
      !/\b20\d{2}\b/.test(title) &&
      update.recruitment.cycleLabel
    ) {
      const cycleYear = update.recruitment.cycleLabel.match(/\b20\d{2}\b/)?.[0];
      if (cycleYear && `${title} (${cycleYear})`.length <= maxTitleLength) {
        title = `${title} (${cycleYear})`;
      }
    }
    if (title.length > maxTitleLength) {
      // Keep the year and answer-key qualifier together on older answer-key notices;
      // leave other notice titles intact so key terms (e.g. city slip, exam dates) are not dropped.
      const answerKey = title.match(
        /\b(?:\d{4} )?(?:official )?(?:model|final|provisional|revised) answer key\b/i,
      )?.[0];
      if (answerKey) {
        const headBudget = maxTitleLength - answerKey.length - 3;
        if (headBudget > 0) {
          const head = title.slice(0, headBudget);
          const start = /\S/.test(title[headBudget] ?? '')
            ? head.replace(/\s+\S*$/, '')
            : head;
          title = `${start.trimEnd()} … ${answerKey}`;
        }
      }
    }
  }
  return publicPageMetadata({
    title,
    description:
      update.summary ||
      `${examUpdateKindLabel(update.kind)} update for ${update.recruitment.title} (${update.recruitment.cycleLabel}).`,
    pathname: `/exam-updates/${update.slug}`,
    detailShareImage: true,
    origin: origin ?? process.env.SITE_URL,
  });
}
