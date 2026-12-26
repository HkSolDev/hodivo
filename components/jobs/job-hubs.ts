import type { Metadata } from 'next';
import { indiaDateKey } from '@/frontend/india-date';
import {
  INDIAN_STATES,
  normalizeIndianState,
  type JobFilters,
} from '@/frontend/public-job-filters';
import type { PublicJobItem } from './job-card';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  publicPageMetadata,
  trustedPublicOrigin,
} from './job-sharing';

export type JobHubGroup = 'urgency' | 'education' | 'sector' | 'state';

export interface JobHub {
  slug: string;
  group: JobHubGroup;
  label: string;
  titlePrefix: string;
  description: string;
  filters: JobFilters;
  relatedSlugs?: readonly string[];
}

const EDUCATION_PATTERNS: Record<string, RegExp> = {
  TENTH: /\b(10th|matric|ssc|high school)\b/i,
  TWELFTH: /\b(12th|10\+2|hsc|higher secondary|intermediate)\b/i,
  DIPLOMA: /\bdiploma\b/i,
  BACHELORS:
    /\b(graduate|graduation|bachelor|b\.?tech|b\.?e\.?|b\.?sc|b\.?a\.?|b\.?com|bba|llb|mbbs)\b/i,
  MASTERS:
    /\b(post\s*graduate|master|m\.?tech|m\.?sc|m\.?a\.?|mba|pgdm|mca)\b/i,
  PHD: /\b(ph\.?d|doctorate)\b/i,
};

export function stateHubSlug(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-');
}

const STATE_HUBS: JobHub[] = INDIAN_STATES.map((state) => ({
  slug: stateHubSlug(state),
  group: 'state',
  label: state,
  titlePrefix: `${state} Govt Jobs`,
  description: `Open ${state} government job notifications with qualification rules, age limits, vacancies, and official recruitment links.`,
  filters: {
    q: state,
    qualification: '',
    sort: 'newest',
    status: 'open',
  },
}));

export const JOB_HUBS: readonly JobHub[] = [
  {
    slug: 'latest',
    group: 'urgency',
    label: 'Latest jobs',
    titlePrefix: 'Latest Govt Jobs',
    description:
      'Most recently published Indian government job notifications with verified deadlines, eligibility rules, and official apply links.',
    filters: { q: '', qualification: '', sort: 'newest', status: 'open' },
  },
  {
    slug: 'closing-soon',
    group: 'urgency',
    label: 'Closing soon',
    titlePrefix: 'Closing Soon Govt Jobs',
    description:
      'Open Indian government job notifications ordered by nearest application deadline so you never miss a last date.',
    filters: { q: '', qualification: '', sort: 'soonest', status: 'open' },
  },
  {
    slug: '10th-pass',
    group: 'education',
    label: '10th pass',
    titlePrefix: '10th Pass Govt Jobs',
    description:
      'Open Indian government job notifications for 10th pass / matriculation candidates with age limits and official links.',
    filters: { q: '', qualification: 'TENTH', sort: 'newest', status: 'open' },
    relatedSlugs: ['12th-pass', 'iti'],
  },
  {
    slug: '12th-pass',
    group: 'education',
    label: '12th pass',
    titlePrefix: '12th Pass Govt Jobs',
    description:
      'Open Indian government job notifications for 12th pass / Higher Secondary candidates with eligibility and official deadlines.',
    filters: {
      q: '',
      qualification: 'TWELFTH',
      sort: 'newest',
      status: 'open',
    },
    relatedSlugs: ['10th-pass', 'diploma'],
  },
  {
    slug: 'diploma',
    group: 'education',
    label: 'Diploma',
    titlePrefix: 'Diploma Govt Jobs',
    description:
      'Open Indian government job notifications for Diploma holders across engineering, technical, and state boards.',
    filters: {
      q: '',
      qualification: 'DIPLOMA',
      sort: 'newest',
      status: 'open',
    },
    relatedSlugs: ['12th-pass', '10th-pass', 'btech'],
  },
  {
    slug: 'graduate',
    group: 'education',
    label: 'Graduate',
    titlePrefix: 'Graduate Govt Jobs',
    description:
      'Open Indian government job notifications requiring a bachelor’s degree, with age relaxations, vacancies, and official links.',
    filters: {
      q: '',
      qualification: 'BACHELORS',
      sort: 'newest',
      status: 'open',
    },
    relatedSlugs: ['12th-pass', 'diploma', '10th-pass'],
  },
  {
    slug: 'postgraduate',
    group: 'education',
    label: 'Postgraduate',
    titlePrefix: 'Postgraduate Govt Jobs',
    description:
      'Open Indian government job notifications for Master’s / Postgraduate degree holders with official eligibility details.',
    filters: {
      q: '',
      qualification: 'MASTERS',
      sort: 'newest',
      status: 'open',
    },
    relatedSlugs: ['graduate', '12th-pass'],
  },
  {
    slug: 'phd',
    group: 'education',
    label: 'PhD',
    titlePrefix: 'PhD Govt Jobs',
    description:
      'Open Indian government research, faculty, and specialist job notifications for PhD candidates.',
    filters: { q: '', qualification: 'PHD', sort: 'newest', status: 'open' },
    relatedSlugs: ['postgraduate', 'graduate'],
  },
  {
    slug: 'btech',
    group: 'sector',
    label: 'B.Tech / B.E.',
    titlePrefix: 'B.Tech Govt Jobs',
    description:
      'Open engineering government job notifications for B.Tech and B.E. graduates across PSUs, railways, and central boards.',
    filters: { q: 'B.Tech', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['graduate', 'diploma'],
  },
  {
    slug: 'mechanical-engineering',
    group: 'sector',
    label: 'Mechanical',
    titlePrefix: 'Mechanical Engineering Govt Jobs',
    description:
      'Open Indian government job notifications for Mechanical Engineering degree and diploma candidates.',
    filters: {
      q: 'Mechanical',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
    relatedSlugs: ['btech', 'diploma'],
  },
  {
    slug: 'electrical-engineering',
    group: 'sector',
    label: 'Electrical',
    titlePrefix: 'Electrical Engineering Govt Jobs',
    description:
      'Open Indian government job notifications for Electrical Engineering degree and diploma candidates.',
    filters: {
      q: 'Electrical',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
    relatedSlugs: ['btech', 'diploma'],
  },
  {
    slug: 'civil-engineering',
    group: 'sector',
    label: 'Civil Engg.',
    titlePrefix: 'Civil Engineering Govt Jobs',
    description:
      'Open Indian government job notifications for Civil Engineering degree and diploma candidates.',
    filters: {
      q: 'Civil Engineering',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
    relatedSlugs: ['btech', 'diploma'],
  },
  {
    slug: 'bsc',
    group: 'sector',
    label: 'B.Sc',
    titlePrefix: 'B.Sc Govt Jobs',
    description:
      'Open Indian government job notifications for B.Sc science graduates.',
    filters: { q: 'B.Sc', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['graduate'],
  },
  {
    slug: 'ba',
    group: 'sector',
    label: 'B.A.',
    titlePrefix: 'B.A. Govt Jobs',
    description:
      'Open Indian government job notifications for B.A. arts graduates.',
    filters: { q: 'B.A.', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['graduate'],
  },
  {
    slug: 'bcom',
    group: 'sector',
    label: 'B.Com',
    titlePrefix: 'B.Com Govt Jobs',
    description:
      'Open Indian government job notifications for B.Com commerce graduates.',
    filters: { q: 'B.Com', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['graduate', 'banking'],
  },
  {
    slug: 'bba',
    group: 'sector',
    label: 'BBA',
    titlePrefix: 'BBA Govt Jobs',
    description:
      'Open Indian government and PSU management job notifications for BBA graduates.',
    filters: { q: 'BBA', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['graduate', 'mba', 'banking'],
  },
  {
    slug: 'mba',
    group: 'sector',
    label: 'MBA',
    titlePrefix: 'MBA Govt Jobs',
    description:
      'Open Indian government, banking, and PSU management job notifications for MBA and PGDM graduates.',
    filters: { q: 'MBA', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['postgraduate', 'graduate', 'banking'],
  },
  {
    slug: 'iti',
    group: 'sector',
    label: 'ITI',
    titlePrefix: 'ITI Govt Jobs',
    description:
      'Open technical, apprentice, and tradesman government job notifications for ITI holders.',
    filters: { q: 'ITI', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['10th-pass', 'diploma'],
  },
  {
    slug: 'llb',
    group: 'sector',
    label: 'Law / LLB',
    titlePrefix: 'LLB Law Govt Jobs',
    description:
      'Open legal officer, judicial, and law graduate government job notifications.',
    filters: { q: 'LLB', qualification: '', sort: 'newest', status: 'open' },
    relatedSlugs: ['graduate'],
  },
  {
    slug: 'police',
    group: 'sector',
    label: 'Police',
    titlePrefix: 'Police Govt Jobs',
    description:
      'Open constable, sub-inspector, and state police recruitment notifications with physical and age eligibility details.',
    filters: { q: 'Police', qualification: '', sort: 'newest', status: 'open' },
  },
  {
    slug: 'railway',
    group: 'sector',
    label: 'Railway',
    titlePrefix: 'Railway Govt Jobs',
    description:
      'Open RRB and Indian Railways recruitment notifications with vacancies, pay level, and official links.',
    filters: {
      q: 'Railway',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
  },
  {
    slug: 'ssc',
    group: 'sector',
    label: 'SSC',
    titlePrefix: 'SSC Govt Jobs',
    description:
      'Open Staff Selection Commission (SSC) recruitment notifications with syllabus, age limits, and official apply portals.',
    filters: { q: 'SSC', qualification: '', sort: 'newest', status: 'open' },
  },
  {
    slug: 'banking',
    group: 'sector',
    label: 'Banking',
    titlePrefix: 'Banking Govt Jobs',
    description:
      'Open public sector bank, RBI, SIDBI, NABARD, and Exim Bank recruitment notifications.',
    filters: { q: 'Bank', qualification: '', sort: 'newest', status: 'open' },
  },
  {
    slug: 'psu',
    group: 'sector',
    label: 'PSU',
    titlePrefix: 'PSU Govt Jobs',
    description:
      'Open Public Sector Undertaking (PSU) recruitment notifications for engineers, trainees, and specialists.',
    filters: { q: 'PSU', qualification: '', sort: 'newest', status: 'open' },
  },
  {
    slug: 'defence',
    group: 'sector',
    label: 'Defence',
    titlePrefix: 'Defence Govt Jobs',
    description:
      'Open Indian Army, Navy, Air Force, BSF, CRPF, and defence recruitment notifications.',
    filters: {
      q: 'Defence',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
  },
  {
    slug: 'teaching',
    group: 'sector',
    label: 'Teaching',
    titlePrefix: 'Teaching Govt Jobs',
    description:
      'Open government teacher, professor, and education department recruitment notifications.',
    filters: {
      q: 'Teacher',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
  },
  ...STATE_HUBS,
];

const HUB_BY_SLUG = new Map<string, JobHub>(
  JOB_HUBS.map((hub) => [hub.slug, hub]),
);

const HUB_ALIASES: Record<string, string> = {
  jammu: 'jammu-and-kashmir',
  kashmir: 'jammu-and-kashmir',
  jk: 'jammu-and-kashmir',
  up: 'uttar-pradesh',
  mp: 'madhya-pradesh',
  wb: 'west-bengal',
  tn: 'tamil-nadu',
  ap: 'andhra-pradesh',
  hp: 'himachal-pradesh',
  'b-tech': 'btech',
  be: 'btech',
  mechanical: 'mechanical-engineering',
  electrical: 'electrical-engineering',
  civil: 'civil-engineering',
};

export const FEATURED_DIRECTORY_HUB_SLUGS = [
  'latest',
  'closing-soon',
  '10th-pass',
  '12th-pass',
  'diploma',
  'graduate',
  'postgraduate',
  'btech',
  'police',
  'railway',
  'banking',
  'ssc',
] as const;

export function findJobHub(slug: string): JobHub | undefined {
  const key = slug.trim().toLowerCase();
  return HUB_BY_SLUG.get(HUB_ALIASES[key] ?? key);
}

export function findEducationHub(
  qualification: JobFilters['qualification'],
): JobHub | undefined {
  if (!qualification) return undefined;
  return JOB_HUBS.find(
    (hub) =>
      hub.group === 'education' && hub.filters.qualification === qualification,
  );
}

export function hubPath(slug: string, page = 1): string {
  const base = `/jobs/${slug}`;
  return page > 1 ? `${base}?page=${page}` : base;
}

export function hubYear(now = new Date()): string {
  return indiaDateKey(now).slice(0, 4);
}

export function hubHeading(hub: JobHub, now = new Date()): string {
  return `${hub.titlePrefix} ${hubYear(now)}`;
}

export interface HubRefineParams {
  qualification: JobFilters['qualification'];
  sort: JobFilters['sort'];
  state: string;
  layout: 'rows' | 'cards';
}

export function parseHubRefineParams(
  hub: JobHub,
  rawSearchParams: Record<string, string | string[] | undefined>,
): HubRefineParams {
  const rawQual = Array.isArray(rawSearchParams.qualification)
    ? ''
    : (rawSearchParams.qualification ?? '');
  const validQual =
    rawQual === 'TENTH' ||
    rawQual === 'TWELFTH' ||
    rawQual === 'DIPLOMA' ||
    rawQual === 'BACHELORS' ||
    rawQual === 'MASTERS' ||
    rawQual === 'PHD'
      ? rawQual
      : '';
  const rawSort = Array.isArray(rawSearchParams.sort)
    ? ''
    : (rawSearchParams.sort ?? '');
  const validSort =
    rawSort === 'newest' ||
    rawSort === 'popular' ||
    rawSort === 'soonest' ||
    rawSort === 'furthest'
      ? rawSort
      : hub.filters.sort;
  const rawState = Array.isArray(rawSearchParams.state)
    ? ''
    : (rawSearchParams.state ?? '');
  const validState =
    hub.group === 'state'
      ? (hub.filters.state ?? hub.label)
      : normalizeIndianState(rawState);
  const rawLayout = Array.isArray(rawSearchParams.layout)
    ? ''
    : (rawSearchParams.layout ?? '');
  return {
    qualification: hub.filters.qualification || validQual,
    sort: validSort,
    state: validState,
    layout: rawLayout === 'cards' ? 'cards' : 'rows',
  };
}

export function isHubRefined(hub: JobHub, refine: HubRefineParams): boolean {
  return (
    refine.layout !== 'rows' ||
    refine.sort !== hub.filters.sort ||
    (hub.group !== 'state' && refine.state !== '') ||
    (!hub.filters.qualification && refine.qualification !== '')
  );
}

export function hubHref(
  hub: JobHub,
  refine: HubRefineParams,
  page = 1,
): string {
  const params = new URLSearchParams();
  if (!hub.filters.qualification && refine.qualification) {
    params.set('qualification', refine.qualification);
  }
  if (hub.group !== 'state' && refine.state) {
    params.set('state', refine.state);
  }
  if (refine.sort !== hub.filters.sort) params.set('sort', refine.sort);
  if (refine.layout !== 'rows') params.set('layout', refine.layout);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `/jobs/${hub.slug}?${query}` : `/jobs/${hub.slug}`;
}

export function hubMetadata(
  hub: JobHub,
  page: number | null,
  total: number,
  origin?: string,
  now = new Date(),
  refined = false,
): Metadata {
  const heading = hubHeading(hub, now);
  if (page === null || refined) {
    return publicPageMetadata({
      title: heading,
      description: hub.description,
      pathname: hubPath(hub.slug),
      origin,
      robots: { index: false, follow: true },
    });
  }
  const pageSuffix = page > 1 ? ` — Page ${page}` : '';
  return publicPageMetadata({
    title: `${heading}${pageSuffix}`,
    description: hub.description,
    pathname: hubPath(hub.slug, page),
    origin,
    robots: total > 0 ? undefined : { index: false, follow: true },
  });
}

export function hubBreadcrumbJsonLd(
  hub: JobHub,
  origin?: string,
  now = new Date(),
): Record<string, unknown> {
  const base =
    trustedPublicOrigin(origin ?? process.env.SITE_URL, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: new URL('/', base).href,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Jobs',
        item: new URL('/jobs', base).href,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: hubHeading(hub, now),
        item: new URL(hubPath(hub.slug), base).href,
      },
    ],
  };
}

/**
 * Pure matcher used by sitemap.ts so only hubs with at least 1 live job
 * are published in sitemap.xml (anti-Soft-404 guard without extra API calls).
 */
export function jobMatchesHub(job: PublicJobItem, hub: JobHub): boolean {
  if (hub.group === 'urgency') return true;
  if (hub.filters.qualification) {
    const pattern = EDUCATION_PATTERNS[hub.filters.qualification];
    return Boolean(pattern && pattern.test(job.educationRequired ?? ''));
  }
  const query = (hub.filters.state ?? hub.filters.q).trim().toLowerCase();
  if (!query) return true;
  const haystack = [
    job.postName,
    job.organization ?? '',
    job.educationRequired ?? '',
    job.source?.name ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}
