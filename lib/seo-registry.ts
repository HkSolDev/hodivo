/**
 * Central SEO & indexability registry for Hodivo (https://hodivo.app).
 *
 * Every public or private route family must be declared here so sitemap
 * generation, robots.txt, metadata, IndexNow, and Google Indexing API
 * enforcement all share one source of truth.
 *
 * Policy invariant:
 * Google Indexing API restrictions (JobPosting only) must NEVER cause
 * educational routes (mock tests, papers, exam updates, typing) to be
 * excluded from Google Search, XML sitemaps, or IndexNow.
 */

export type SeoContentFamily =
  | 'home'
  | 'jobs'
  | 'job-hubs'
  | 'corporate'
  | 'exam-prep'
  | 'exam-updates'
  | 'papers'
  | 'mock-tests'
  | 'typing'
  | 'tools'
  | 'static-info'
  | 'private-user'
  | 'private-practice'
  | 'admin-internal';

export interface SeoRoutePolicy {
  readonly id: string;
  readonly pattern: string;
  readonly family: SeoContentFamily;
  readonly indexable: boolean;
  readonly inSitemap: boolean;
  readonly indexNowEligible: boolean;
  /** Only active JobPosting detail pages qualify for Google Indexing API. */
  readonly googleIndexingApiEligible: boolean;
  readonly notes: string;
}

export const SEO_ROUTE_REGISTRY: readonly SeoRoutePolicy[] = [
  {
    id: 'auth-discovery',
    pattern: '/auth.md',
    family: 'static-info',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Public sign-in instructions for assistants.',
  },
  {
    id: 'home',
    pattern: '/',
    family: 'home',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Primary landing page and live recruitment feed.',
  },
  {
    id: 'jobs-index',
    pattern: '/jobs',
    family: 'jobs',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Active government jobs catalogue.',
  },
  {
    id: 'jobs-closed',
    pattern: '/jobs/closed',
    family: 'jobs',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Historical closed recruitments for reference.',
  },
  {
    id: 'jobs-hub',
    pattern: '/jobs/hub/[slug]',
    family: 'job-hubs',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Curated qualification, state, and category hubs.',
  },
  {
    id: 'jobs-detail',
    pattern: '/jobs/[id]',
    family: 'jobs',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: true,
    notes: 'Individual recruitment posting with JobPosting JSON-LD.',
  },
  {
    id: 'corporate-jobs-index',
    pattern: '/corporate/jobs',
    family: 'corporate',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public corporate jobs catalogue.',
  },
  {
    id: 'corporate-jobs-detail',
    pattern: '/corporate/jobs/[slug]',
    family: 'corporate',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Individual corporate job posting with JobPosting JSON-LD.',
  },
  {
    id: 'corporate-prepare-index',
    pattern: '/corporate/prepare',
    family: 'corporate',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public corporate role preparation catalogue.',
  },
  {
    id: 'corporate-prepare-detail',
    pattern: '/corporate/prepare/[slug]',
    family: 'corporate',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Individual corporate role preparation learning path.',
  },
  {
    id: 'government-prepare-index',
    pattern: '/prepare/government',
    family: 'exam-prep',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Published government courses. Noindex while there are none.',
  },
  {
    id: 'government-prepare-detail',
    pattern: '/prepare/government/[...path]',
    family: 'exam-prep',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'One course: syllabus, progress tracker and practice.',
  },
  {
    id: 'corporate-saved',
    pattern: '/corporate/saved',
    family: 'private-user',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Signed-in user saved and applied corporate jobs.',
  },
  {
    id: 'exam-updates-index',
    pattern: '/exam-updates',
    family: 'exam-updates',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Exam results, admit cards, answer keys, and exam city slips.',
  },
  {
    id: 'exam-updates-detail',
    pattern: '/exam-updates/[slug]',
    family: 'exam-updates',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Individual official exam update notice.',
  },
  {
    id: 'papers-index',
    pattern: '/papers',
    family: 'papers',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Previous-year question paper catalogue.',
  },
  {
    id: 'papers-exam-hub',
    pattern: '/papers/[examKey]',
    family: 'papers',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Exam-specific previous-year question paper hub.',
  },
  {
    id: 'papers-detail',
    pattern: '/papers/[examKey]/[paperSlug]',
    family: 'papers',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Individual previous-year question paper HTML landing page.',
  },
  {
    id: 'mock-tests-index',
    pattern: '/mock-tests',
    family: 'mock-tests',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public mock test and PYQ practice catalogue.',
  },
  {
    id: 'mock-tests-exam-hub',
    pattern: '/mock-tests/[examKey]',
    family: 'mock-tests',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public exam-specific mock test & topic practice hub.',
  },
  {
    id: 'mock-tests-set-landing',
    pattern: '/mock-tests/[examKey]/[setSlug]',
    family: 'mock-tests',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes:
      'Public server-rendered landing page for published papers & substantial topic/section sets (>=10 Qs); private execution stays session-gated.',
  },
  {
    id: 'mock-tests-timed-demo',
    pattern: '/mock-tests/timed-demo',
    family: 'private-practice',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Internal/demo timed runner; excluded from indexing.',
  },
  {
    id: 'typing-index',
    pattern: '/typing',
    family: 'typing',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public government exam typing practice.',
  },
  {
    id: 'typing-exam',
    pattern: '/typing/exam',
    family: 'typing',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public real-exam typing simulation.',
  },
  {
    id: 'typing-leaderboard',
    pattern: '/typing/leaderboard',
    family: 'typing',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Live dynamic leaderboard; excluded from sitemap.',
  },
  {
    id: 'typing-progress',
    pattern: '/typing/progress',
    family: 'private-user',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'User-specific typing history; private.',
  },
  {
    id: 'tools-prepare-file',
    pattern: '/tools/prepare-file',
    family: 'tools',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public photo/signature/PDF preparation tool for exam forms.',
  },
  {
    id: 'advertise',
    pattern: '/advertise',
    family: 'static-info',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Public advertising guide and placement previews.',
  },
  {
    id: 'advertise-new',
    pattern: '/advertise/new',
    family: 'static-info',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Signed-in advertiser creative editor.',
  },
  {
    id: 'advertise-my-ads',
    pattern: '/advertise/my-ads',
    family: 'static-info',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Private advertiser drafts and campaigns.',
  },
  {
    id: 'how-it-works',
    pattern: '/how-it-works',
    family: 'static-info',
    indexable: true,
    inSitemap: true,
    indexNowEligible: true,
    googleIndexingApiEligible: false,
    notes: 'Platform methodology and eligibility guide.',
  },
  {
    id: 'privacy',
    pattern: '/privacy',
    family: 'static-info',
    indexable: true,
    inSitemap: true,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Privacy policy.',
  },
  {
    id: 'terms',
    pattern: '/terms',
    family: 'static-info',
    indexable: true,
    inSitemap: true,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Terms of use and independence disclaimer.',
  },
  {
    id: 'private-profile',
    pattern: '/profile',
    family: 'private-user',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Signed-in user profile.',
  },
  {
    id: 'private-saved',
    pattern: '/saved',
    family: 'private-user',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Signed-in user saved jobs.',
  },
  {
    id: 'private-results',
    pattern: '/results',
    family: 'private-user',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Personalized eligibility match results.',
  },
  {
    id: 'auth-sign-in',
    pattern: '/sign-in',
    family: 'private-user',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Authentication flow.',
  },
  {
    id: 'auth-error',
    pattern: '/auth/error',
    family: 'private-user',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Authentication error screen.',
  },
  {
    id: 'admin-review',
    pattern: '/admin/review',
    family: 'admin-internal',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Internal review console.',
  },
  {
    id: 'admin-review-detail',
    pattern: '/admin/review/[id]',
    family: 'admin-internal',
    indexable: false,
    inSitemap: false,
    indexNowEligible: false,
    googleIndexingApiEligible: false,
    notes: 'Internal draft review detail.',
  },
] as const;

const PRIVATE_PREFIXES = [
  '/advertise/new',
  '/advertise/my-ads',
  '/profile',
  '/saved',
  '/results',
  '/sign-in',
  '/auth/',
  '/admin/',
  '/api/',
  '/internal/',
  '/typing/progress',
  '/mock-tests/timed-demo',
  '/corporate/saved',
] as const;

const MOCK_TEST_DEEP_SESSION_RE = /^\/mock-tests\/[^/]+\/[^/]+\/.+/;

/**
 * Returns true when a pathname is safe and eligible for IndexNow / public
 * search discovery. Rejects private, auth, admin, API, and session-gated routes.
 */
export function isPublicIndexablePath(pathname: string): boolean {
  if (!pathname.startsWith('/')) return false;
  if (pathname === '/auth.md') return false;
  for (const prefix of PRIVATE_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(prefix)) {
      return false;
    }
  }
  if (MOCK_TEST_DEEP_SESSION_RE.test(pathname)) {
    return false;
  }
  return true;
}

export const MIN_SUBSTANTIAL_PRACTICE_QUESTIONS = 5;

export interface MockTestSetEligibilityInput {
  readonly kind: 'paper' | 'section' | 'topic' | string;
  readonly questionCount: number;
  readonly setSlug?: string;
}

export interface MockTestSetEligibilityResult {
  readonly indexable: boolean;
  readonly inSitemap: boolean;
  readonly robots: { readonly index: boolean; readonly follow: boolean };
  readonly reason: string;
}

/**
 * Single source of truth for individual mock-test and practice-set SEO
 * eligibility. Used identically by page metadata, sitemap generation, and
 * backfill checks so rules never drift.
 */
export function evaluateMockTestSetEligibility(
  input: MockTestSetEligibilityInput,
): MockTestSetEligibilityResult {
  if (!Number.isFinite(input.questionCount) || input.questionCount <= 0) {
    return {
      indexable: false,
      inSitemap: false,
      robots: { index: false, follow: true },
      reason: 'empty_set',
    };
  }
  if (input.kind === 'paper') {
    return {
      indexable: true,
      inSitemap: true,
      robots: { index: true, follow: true },
      reason: 'published_paper_set',
    };
  }
  if (input.questionCount >= MIN_SUBSTANTIAL_PRACTICE_QUESTIONS) {
    return {
      indexable: true,
      inSitemap: true,
      robots: { index: true, follow: true },
      reason: 'substantial_practice_set',
    };
  }
  return {
    indexable: false,
    inSitemap: false,
    robots: { index: false, follow: true },
    reason: 'below_min_practice_threshold',
  };
}
