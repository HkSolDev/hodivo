import type { Metadata } from 'next';
import { indiaDateKey } from '../../frontend/india-date';
import { isSafeJobId } from '../../frontend/job-id';
import { splitQualificationPoints } from '../../lib/jobs/format-qualification';
import { COMMUNITY_PLATFORMS } from '../../frontend/community-links';
import type { JobDetailData } from './job-detail-content';

export { isSafeJobId };

export const DEFAULT_PRODUCTION_ORIGIN = 'https://hodivo.app';

export const HOME_SEO_TITLE =
  'Hodivo — Indian Government Jobs, Eligibility & Official Notifications';

export const HOME_SEO_DESCRIPTION =
  'Discover live Indian government job notifications across central, state, PSU, banking, defence and research roles. Compare education and age eligibility, check vacancies and application deadlines, and verify official recruitment links.';

export const HOW_IT_WORKS_SEO_TITLE = 'How It Works';

export const HOW_IT_WORKS_SEO_DESCRIPTION =
  'Understand how Hodivo matches government job notifications, what eligibility details are compared, and what to verify in the official recruitment notice before applying.';

function isLocalhostHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

function isStagingOrPreviewHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const labels = lower.split('.');
  return labels.some(
    (label) =>
      label === 'staging' ||
      label === 'stage' ||
      label === 'preview' ||
      label.startsWith('staging-') ||
      label.endsWith('-staging') ||
      label.startsWith('preview-') ||
      label.endsWith('-preview'),
  );
}

export function stripBrandSuffix(value: string): string {
  let current = value.trim();
  while (/\s*[|—-]\s*Hodivo$/i.test(current)) {
    current = current.replace(/\s*[|—-]\s*Hodivo$/i, '').trim();
  }
  return current;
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

// Strips only recognizable advertisement reference suffixes for display. The stored
// postName keeps them: they identify the post. Real codes (ES2, trade) survive.
export function displayJobName(postName: string): string {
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
  // Long file numbers such as "F.No.- A-30/120/2026-Admn-I (NDMA)" are references.
  // A comma, a spaced dash or slash, or "for" means extra words that may tell posts apart.
  const fileNumber = /\s+\[advt\b[^\[\]]*\/[^\[\]]*\]\s*$/i.exec(postName);
  if (fileNumber && !/,|\s[-/]\s|\bfor\b/i.test(fileNumber[0])) {
    return postName.slice(0, fileNumber.index).trimEnd() || postName;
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

// Google cuts snippets to the screen width; this keeps the important words visible.
const DESCRIPTION_LIMIT = 155;

function clipText(value: string, limit: number): string {
  const text = value.trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const lastSpace = cut.slice(0, -1).lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > limit / 2 ? lastSpace : limit - 1).replace(/[\s,;:·—-]+$/, '')}…`;
}

// A reviewed plain-language name wins; postName identifies the post and stays as stored.
export function jobDisplayName(job: {
  postName: string;
  reviewedDetails?: unknown;
}): string {
  const reviewed = job.reviewedDetails as { display_title?: unknown } | null;
  return typeof reviewed?.display_title === 'string' &&
    reviewed.display_title.trim()
    ? reviewed.display_title.trim()
    : displayJobName(job.postName);
}

export function parseTrustedOriginUrl(
  origin: string,
  options: { allowLocalhost?: boolean } = {},
): URL {
  const allowLocalhost = options.allowLocalhost ?? true;
  const base = new URL(origin);
  if (
    !['https:', 'http:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  ) {
    throw new Error('SITE_URL must be an HTTP(S) public origin.');
  }
  const isLocal = isLocalhostHost(base.hostname);
  if (isLocal && !allowLocalhost) {
    throw new Error(
      'Localhost origin is not allowed for production discovery output.',
    );
  }
  if (!isLocal && base.protocol !== 'https:') {
    throw new Error('Non-localhost SITE_URL must use HTTPS.');
  }
  if (isStagingOrPreviewHost(base.hostname)) {
    throw new Error(
      'Staging or preview origins are not allowed as canonical origins.',
    );
  }
  return base;
}

export function trustedPublicOrigin(
  origin = process.env.SITE_URL,
  options: { allowLocalhost?: boolean; fallbackOrigin?: string } = {},
): string | undefined {
  const candidate = origin?.trim();
  if (!candidate) {
    return options.fallbackOrigin;
  }
  try {
    return parseTrustedOriginUrl(candidate, options).origin;
  } catch {
    return options.fallbackOrigin;
  }
}

export function jobPath(id: string, slug?: string | null): string {
  const target =
    typeof slug === 'string' && slug.trim() && isSafeJobId(slug.trim())
      ? slug.trim()
      : id;
  return `/jobs/${encodeURIComponent(target)}`;
}

export function jobShareUrl(
  id: string,
  origin: string,
  slug?: string | null,
): string {
  return new URL(jobPath(id, slug), origin).href;
}

function formatJobFallbackTitle(
  postName: string,
  organization?: string,
): string {
  const maxLen = 69 - ' | Hodivo'.length;
  if (
    !organization ||
    postName.toLowerCase().includes(organization.toLowerCase())
  ) {
    return postName.length <= maxLen
      ? postName
      : `${postName
          .slice(0, maxLen - 1)
          .replace(/\s+\S*$/, '')
          .trimEnd()}…`;
  }
  const combined = `${postName} — ${organization}`;
  if (combined.length <= maxLen) return combined;
  if (postName.length <= maxLen) return postName;
  return `${postName
    .slice(0, maxLen - 1)
    .replace(/\s+\S*$/, '')
    .trimEnd()}…`;
}

function formatQualificationSummary(
  text: string | null | undefined,
): string | undefined {
  const points = splitQualificationPoints(text);
  if (!points.length) return text?.trim() || undefined;

  return points.reduce((summary, point) => {
    if (!summary) return point;
    const separator =
      /:$/.test(summary) || /\b(?:plus|or|and)$/i.test(summary) ? ' ' : '; ';
    return summary + separator + point;
  }, '');
}

export function jobMetadata(job: JobDetailData, origin?: string): Metadata {
  const reviewed = job.reviewedDetails;
  const rawOrganization = reviewed?.recruiting_body ?? job.organization;
  const postName =
    stripBrandSuffix(jobDisplayName(job)) || 'Government Job Notification';
  const organization = rawOrganization
    ? stripBrandSuffix(rawOrganization)
    : undefined;
  const title =
    (job.seoTitle && stripBrandSuffix(job.seoTitle)) ||
    formatJobFallbackTitle(postName, organization);
  const vacancies = reviewed?.vacancies ?? job.vacancies;
  const deadline = reviewed?.application_last_date ?? job.applicationLastDate;
  const rawEducation = job.educationRequired ?? reviewed?.education_required;
  const cleanEducation = formatQualificationSummary(rawEducation);
  const details = [
    postName,
    vacancies != null ? vacancyLabel(vacancies) : null,
    deadline ? `Last date: ${deadline.slice(0, 10)}` : null,
    reviewed?.locations?.[0],
    cleanEducation,
  ]
    .filter(Boolean)
    .join(' · ');
  const description = clipText(details, DESCRIPTION_LIMIT);
  if (!origin) return { title, description };
  const base = parseTrustedOriginUrl(origin);
  const url = jobShareUrl(job.id, base.origin, job.slug);
  const image = {
    url: `${url}/share-image`,
    width: 1200,
    height: 630,
    alt: title,
  };
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', title, description, url, images: [image] },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  };
}

function isoCalendarDate(
  value: string | Date | null | undefined,
): string | null {
  if (!value) return null;
  const raw =
    value instanceof Date
      ? value.toISOString().slice(0, 10)
      : typeof value === 'string'
        ? value.trim().slice(0, 10)
        : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== raw
    ? null
    : raw;
}

const INDIAN_STATE_ALIASES: Record<string, string> = {
  'andhra pradesh': 'Andhra Pradesh',
  ap: 'Andhra Pradesh',
  'arunachal pradesh': 'Arunachal Pradesh',
  ar: 'Arunachal Pradesh',
  assam: 'Assam',
  as: 'Assam',
  bihar: 'Bihar',
  br: 'Bihar',
  chhattisgarh: 'Chhattisgarh',
  cg: 'Chhattisgarh',
  goa: 'Goa',
  ga: 'Goa',
  gujarat: 'Gujarat',
  gj: 'Gujarat',
  haryana: 'Haryana',
  hr: 'Haryana',
  'himachal pradesh': 'Himachal Pradesh',
  hp: 'Himachal Pradesh',
  jharkhand: 'Jharkhand',
  jh: 'Jharkhand',
  karnataka: 'Karnataka',
  ka: 'Karnataka',
  kerala: 'Kerala',
  kl: 'Kerala',
  'madhya pradesh': 'Madhya Pradesh',
  mp: 'Madhya Pradesh',
  maharashtra: 'Maharashtra',
  mh: 'Maharashtra',
  manipur: 'Manipur',
  mn: 'Manipur',
  meghalaya: 'Meghalaya',
  ml: 'Meghalaya',
  mizoram: 'Mizoram',
  mz: 'Mizoram',
  nagaland: 'Nagaland',
  nl: 'Nagaland',
  odisha: 'Odisha',
  orissa: 'Odisha',
  od: 'Odisha',
  or: 'Odisha',
  punjab: 'Punjab',
  pb: 'Punjab',
  rajasthan: 'Rajasthan',
  rj: 'Rajasthan',
  sikkim: 'Sikkim',
  sk: 'Sikkim',
  'tamil nadu': 'Tamil Nadu',
  tn: 'Tamil Nadu',
  telangana: 'Telangana',
  tg: 'Telangana',
  ts: 'Telangana',
  tripura: 'Tripura',
  tr: 'Tripura',
  'uttar pradesh': 'Uttar Pradesh',
  up: 'Uttar Pradesh',
  uttarakhand: 'Uttarakhand',
  uk: 'Uttarakhand',
  ua: 'Uttarakhand',
  'west bengal': 'West Bengal',
  wb: 'West Bengal',
  'andaman and nicobar islands': 'Andaman and Nicobar Islands',
  'andaman & nicobar islands': 'Andaman and Nicobar Islands',
  an: 'Andaman and Nicobar Islands',
  chandigarh: 'Chandigarh',
  ch: 'Chandigarh',
  'dadra and nagar haveli and daman and diu':
    'Dadra and Nagar Haveli and Daman and Diu',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  dd: 'Dadra and Nagar Haveli and Daman and Diu',
  dn: 'Dadra and Nagar Haveli and Daman and Diu',
  delhi: 'Delhi',
  'nct of delhi': 'Delhi',
  'government of nct of delhi': 'Delhi',
  dl: 'Delhi',
  'jammu and kashmir': 'Jammu and Kashmir',
  'jammu & kashmir': 'Jammu and Kashmir',
  jk: 'Jammu and Kashmir',
  'j&k': 'Jammu and Kashmir',
  ladakh: 'Ladakh',
  la: 'Ladakh',
  lakshadweep: 'Lakshadweep',
  ld: 'Lakshadweep',
  puducherry: 'Puducherry',
  pondicherry: 'Puducherry',
  py: 'Puducherry',
};

const REMOTE_LOCATION_RE =
  /^(?:remote|work from home|wfh|telecommute)\b|\b(?:fully remote|work from home|telecommute)\b/i;
const NATIONWIDE_INDIA_RE =
  /^(?:all[- ]?india|pan[- ]?india)\b|\bacross india\b|\banywhere in india\b/i;

const MAJOR_INDIAN_CITY_REGIONS: Record<
  string,
  { locality: string; region: string }
> = {
  'new delhi': { locality: 'New Delhi', region: 'Delhi' },
  bengaluru: { locality: 'Bengaluru', region: 'Karnataka' },
  bangalore: { locality: 'Bengaluru', region: 'Karnataka' },
  mumbai: { locality: 'Mumbai', region: 'Maharashtra' },
  pune: { locality: 'Pune', region: 'Maharashtra' },
  nagpur: { locality: 'Nagpur', region: 'Maharashtra' },
  chennai: { locality: 'Chennai', region: 'Tamil Nadu' },
  kolkata: { locality: 'Kolkata', region: 'West Bengal' },
  hyderabad: { locality: 'Hyderabad', region: 'Telangana' },
  ahmedabad: { locality: 'Ahmedabad', region: 'Gujarat' },
  surat: { locality: 'Surat', region: 'Gujarat' },
  jaipur: { locality: 'Jaipur', region: 'Rajasthan' },
  lucknow: { locality: 'Lucknow', region: 'Uttar Pradesh' },
  kanpur: { locality: 'Kanpur', region: 'Uttar Pradesh' },
  varanasi: { locality: 'Varanasi', region: 'Uttar Pradesh' },
  noida: { locality: 'Noida', region: 'Uttar Pradesh' },
  patna: { locality: 'Patna', region: 'Bihar' },
  bhopal: { locality: 'Bhopal', region: 'Madhya Pradesh' },
  indore: { locality: 'Indore', region: 'Madhya Pradesh' },
  kochi: { locality: 'Kochi', region: 'Kerala' },
  thiruvananthapuram: { locality: 'Thiruvananthapuram', region: 'Kerala' },
  bhubaneswar: { locality: 'Bhubaneswar', region: 'Odisha' },
  guwahati: { locality: 'Guwahati', region: 'Assam' },
  ranchi: { locality: 'Ranchi', region: 'Jharkhand' },
  raipur: { locality: 'Raipur', region: 'Chhattisgarh' },
  dehradun: { locality: 'Dehradun', region: 'Uttarakhand' },
  shimla: { locality: 'Shimla', region: 'Himachal Pradesh' },
  srinagar: { locality: 'Srinagar', region: 'Jammu and Kashmir' },
  jammu: { locality: 'Jammu', region: 'Jammu and Kashmir' },
  mohali: { locality: 'Mohali', region: 'Punjab' },
};

function normalizeIndianRegion(value: string): string | null {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, ' ');
  return INDIAN_STATE_ALIASES[cleaned] ?? null;
}

type PostalAddressJsonLd = {
  '@type': 'PostalAddress';
  addressLocality?: string;
  addressRegion?: string;
  addressCountry: 'IN';
};

function parseJobPostalAddress(
  rawLocation: string,
): PostalAddressJsonLd | null {
  const trimmed = rawLocation.trim();
  if (!trimmed || REMOTE_LOCATION_RE.test(trimmed)) {
    return null;
  }
  if (NATIONWIDE_INDIA_RE.test(trimmed)) {
    return {
      '@type': 'PostalAddress',
      addressCountry: 'IN',
    };
  }

  const stateOnly = normalizeIndianRegion(trimmed);
  if (stateOnly) {
    return {
      '@type': 'PostalAddress',
      addressRegion: stateOnly,
      addressCountry: 'IN',
    };
  }

  const parenMatch = /^(.+?)\s*\(([^()]+)\)$/.exec(trimmed);
  if (parenMatch) {
    const cityPart = parenMatch[1]!.trim();
    const regionPart = parenMatch[2]!.trim();
    const normalizedRegion = normalizeIndianRegion(regionPart);
    if (normalizedRegion) {
      return {
        '@type': 'PostalAddress',
        ...(cityPart ? { addressLocality: cityPart } : {}),
        addressRegion: normalizedRegion,
        addressCountry: 'IN',
      };
    }
  }

  const commaParts = trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (commaParts.length >= 2) {
    const lastPart = commaParts[commaParts.length - 1]!;
    const region = normalizeIndianRegion(lastPart) ?? lastPart;
    const locality = commaParts.slice(0, -1).join(', ');
    return {
      '@type': 'PostalAddress',
      ...(locality ? { addressLocality: locality } : {}),
      addressRegion: region,
      addressCountry: 'IN',
    };
  }

  const knownCity = MAJOR_INDIAN_CITY_REGIONS[trimmed.toLowerCase()];
  if (knownCity) {
    return {
      '@type': 'PostalAddress',
      addressLocality: knownCity.locality,
      addressRegion: knownCity.region,
      addressCountry: 'IN',
    };
  }

  return {
    '@type': 'PostalAddress',
    addressLocality: trimmed,
    addressCountry: 'IN',
  };
}

function mapEmploymentType(rawType: string | null | undefined): string | null {
  if (!rawType || !rawType.trim()) return null;
  const lower = rawType.trim().toLowerCase();
  if (/\b(?:intern|internship|apprentice|apprenticeship)\b/.test(lower)) {
    return 'INTERN';
  }
  if (/\bpart[- ]?time\b/.test(lower)) {
    return 'PART_TIME';
  }
  if (/\b(?:contract|contractual|deputation)\b/.test(lower)) {
    return 'CONTRACTOR';
  }
  if (/\b(?:temporary|casual|honorarium|adhoc|ad-hoc)\b/.test(lower)) {
    return 'TEMPORARY';
  }
  if (/\bvolunteer\b/.test(lower)) {
    return 'VOLUNTEER';
  }
  if (
    /\b(?:permanent|regular|direct recruitment|full[- ]?time|commissioned|short service commission)\b/.test(
      lower,
    )
  ) {
    return 'FULL_TIME';
  }
  return null;
}

function mapPayPeriodToUnitText(
  period: string | null | undefined,
): 'HOUR' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' {
  const lower = (period ?? '').trim().toLowerCase();
  if (lower.includes('hour')) return 'HOUR';
  if (lower.includes('day') || lower.includes('daily')) return 'DAY';
  if (lower.includes('week')) return 'WEEK';
  if (lower.includes('year') || lower.includes('annual')) return 'YEAR';
  return 'MONTH';
}

function buildBaseSalaryJsonLd(
  pay: JobDetailData['reviewedDetails'] extends infer R
    ? R extends { pay?: infer P }
      ? P
      : unknown
    : unknown,
): Record<string, unknown> | null {
  if (!pay || typeof pay !== 'object') return null;
  const record = pay as Record<string, unknown>;
  const rawMin = record.minimum_amount ?? record.min;
  const rawMax = record.maximum_amount ?? record.max;
  const minValue =
    typeof rawMin === 'number' && Number.isFinite(rawMin) && rawMin > 0
      ? rawMin
      : null;
  const maxValue =
    typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
      ? rawMax
      : null;
  if (minValue === null && maxValue === null) return null;

  const currency =
    typeof record.currency === 'string' && record.currency.trim()
      ? record.currency.trim().toUpperCase()
      : 'INR';
  const quantitativeValue: Record<string, unknown> = {
    '@type': 'QuantitativeValue',
    unitText: mapPayPeriodToUnitText(
      typeof record.period === 'string' ? record.period : null,
    ),
  };
  if (minValue !== null && maxValue !== null) {
    if (minValue === maxValue) {
      quantitativeValue.value = minValue;
    } else {
      quantitativeValue.minValue = Math.min(minValue, maxValue);
      quantitativeValue.maxValue = Math.max(minValue, maxValue);
    }
  } else {
    quantitativeValue.value = minValue ?? maxValue;
  }

  return {
    '@type': 'MonetaryAmount',
    currency,
    value: quantitativeValue,
  };
}

function isExplicitlyRemoteJob(
  reviewed: JobDetailData['reviewedDetails'],
  rawLocations: string[],
): boolean {
  if (rawLocations.some((loc) => REMOTE_LOCATION_RE.test(loc.trim()))) {
    return true;
  }
  const remoteFields = [
    reviewed?.employment_type,
    ...(Array.isArray(reviewed?.other_requirements)
      ? reviewed.other_requirements
      : []),
  ];
  return remoteFields.some(
    (entry) =>
      typeof entry === 'string' &&
      /\b(?:fully remote|work from home|telecommute)\b/i.test(entry),
  );
}

export const vacancyLabel = (count: number) =>
  `${count.toLocaleString('en-IN')} ${count === 1 ? 'vacancy' : 'vacancies'}`;

export function ageRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  if (min != null && max != null) return `${min}–${max} years`;
  if (max != null) return `Up to ${max} years`;
  if (min != null) return `At least ${min} years`;
  return null;
}

export function jobApplicationDaysRemaining(
  job: Pick<JobDetailData, 'applicationLastDate' | 'reviewedDetails'>,
  now = new Date(),
): number | null {
  const deadline =
    job.reviewedDetails?.application_last_date ?? job.applicationLastDate;
  const validThrough = isoCalendarDate(deadline);
  if (!validThrough) return null;
  return (
    (Date.parse(validThrough) - Date.parse(indiaDateKey(now))) / 86_400_000
  );
}

export type DeadlineUrgencyTier =
  'closed' | 'critical' | 'soon' | 'normal' | 'unknown';

export function jobDeadlineUrgency(
  daysRemaining: number | null,
  applicationWindowDays?: number | null,
): {
  tier: DeadlineUrgencyTier;
  daysRemaining: number | null;
  progressPercent: number | null;
} {
  if (daysRemaining === null) {
    return { tier: 'unknown', daysRemaining: null, progressPercent: null };
  }
  if (daysRemaining < 0) {
    return { tier: 'closed', daysRemaining, progressPercent: 100 };
  }
  const tier: DeadlineUrgencyTier =
    daysRemaining <= 1 ? 'critical' : daysRemaining <= 7 ? 'soon' : 'normal';

  let progressPercent: number;
  if (daysRemaining === 0) {
    progressPercent = 100;
  } else if (
    typeof applicationWindowDays === 'number' &&
    applicationWindowDays > 0
  ) {
    const elapsed = Math.max(0, applicationWindowDays - daysRemaining);
    const raw = Math.round((elapsed / applicationWindowDays) * 100);
    progressPercent = Math.min(96, Math.max(12, raw));
  } else if (daysRemaining === 1) {
    progressPercent = 92;
  } else if (daysRemaining <= 7) {
    progressPercent = Math.round(70 + ((7 - daysRemaining) / 6) * 18);
  } else {
    progressPercent = 35;
  }

  return { tier, daysRemaining, progressPercent };
}

export function isJobApplicationClosed(
  job: Pick<JobDetailData, 'applicationLastDate' | 'reviewedDetails'>,
  now = new Date(),
): boolean {
  const days = jobApplicationDaysRemaining(job, now);
  return days !== null && days < 0;
}

/**
 * Builds schema.org/JobPosting JSON-LD from verified job fields for search engines and AI Overviews.
 * Returns null when the official publication date is unknown, the vacancy deadline has passed,
 * or verified work location / remote applicability is missing.
 */
export function jobPostingJsonLd(
  job: JobDetailData,
  origin?: string,
  now = new Date(),
): Record<string, unknown> | null {
  const reviewed = job.reviewedDetails;
  const datePosted = isoCalendarDate(
    job.officialPostedDate ?? reviewed?.official_posted_date,
  );
  if (!datePosted || isJobApplicationClosed(job, now)) {
    return null;
  }

  const deadline = reviewed?.application_last_date ?? job.applicationLastDate;
  const validThrough = isoCalendarDate(deadline);

  const locations =
    reviewed?.locations?.map((loc) => loc.trim()).filter(Boolean) ?? [];
  const isRemote = isExplicitlyRemoteJob(reviewed, locations);
  const seenAddresses = new Set<string>();
  const physicalAddresses: PostalAddressJsonLd[] = [];
  for (const loc of locations) {
    const address = parseJobPostalAddress(loc);
    if (!address) continue;
    const key = JSON.stringify(address);
    if (seenAddresses.has(key)) continue;
    seenAddresses.add(key);
    physicalAddresses.push(address);
  }

  if (physicalAddresses.length === 0 && !isRemote) {
    return null;
  }

  const rawOrganization =
    reviewed?.recruiting_body ?? job.organization ?? job.source?.name;
  const postName =
    stripBrandSuffix(jobDisplayName(job)) || 'Government Job Notification';
  const organization = rawOrganization
    ? stripBrandSuffix(rawOrganization)
    : undefined;
  if (!organization) {
    return null;
  }
  const vacancies = reviewed?.vacancies ?? job.vacancies;
  const rawEducation = job.educationRequired ?? reviewed?.education_required;
  const educationText = formatQualificationSummary(rawEducation);
  const base = parseTrustedOriginUrl(origin ?? DEFAULT_PRODUCTION_ORIGIN);
  const url = jobShareUrl(job.id, base.origin, job.slug);

  const descriptionParts = [
    organization ? `Recruiting body: ${organization}` : null,
    educationText ? `Qualification: ${educationText}` : null,
    vacancies != null
      ? `Vacancies: ${vacancies.toLocaleString('en-IN')}`
      : null,
    validThrough ? `Last date: ${validThrough}` : null,
    locations.length ? `Locations: ${locations.join(', ')}` : null,
  ].filter(Boolean);

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: postName,
    description:
      descriptionParts.join(' · ') ||
      `${postName} government recruitment notification on Hodivo.`,
    hiringOrganization: {
      '@type': 'Organization',
      name: organization,
    },
    datePosted,
    url,
    mainEntityOfPage: url,
  };

  if (validThrough) {
    jsonLd.validThrough = validThrough;
  }
  const employmentType = mapEmploymentType(reviewed?.employment_type);
  if (employmentType) {
    jsonLd.employmentType = employmentType;
  }
  const baseSalary = buildBaseSalaryJsonLd(reviewed?.pay);
  if (baseSalary) {
    jsonLd.baseSalary = baseSalary;
  }
  if (vacancies != null && vacancies > 0) {
    jsonLd.totalJobOpenings = vacancies;
  }
  if (physicalAddresses.length) {
    jsonLd.jobLocation = physicalAddresses.map((address) => ({
      '@type': 'Place',
      address,
    }));
  }
  if (isRemote) {
    jsonLd.jobLocationType = 'TELECOMMUTE';
    const remoteRegions = physicalAddresses
      .map((address) => address.addressRegion)
      .filter((region): region is string => Boolean(region));
    jsonLd.applicantLocationRequirements =
      remoteRegions.length > 0
        ? remoteRegions.map((name) => ({ '@type': 'State', name }))
        : { '@type': 'Country', name: 'India' };
  }

  return jsonLd;
}

/**
 * Builds page JSON-LD for /jobs/[id]: active jobs get JobPosting, expired jobs swap
 * to Article, and all jobs include BreadcrumbList for shallow Googlebot hierarchy.
 */
export function jobDetailJsonLd(
  job: JobDetailData,
  origin?: string,
  now = new Date(),
): Array<Record<string, unknown>> {
  const base = parseTrustedOriginUrl(origin ?? DEFAULT_PRODUCTION_ORIGIN);
  const url = jobShareUrl(job.id, base.origin, job.slug);
  const postName =
    stripBrandSuffix(jobDisplayName(job)) || 'Government Job Notification';
  const organization = stripBrandSuffix(
    job.reviewedDetails?.recruiting_body ?? job.organization ?? '',
  );

  const breadcrumb: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: new URL('/', base.origin).href,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Jobs',
        item: new URL('/jobs', base.origin).href,
      },
      { '@type': 'ListItem', position: 3, name: postName, item: url },
    ],
  };

  const posting = jobPostingJsonLd(job, origin, now);
  if (posting) return [posting, breadcrumb];

  if (!isJobApplicationClosed(job, now)) return [breadcrumb];

  const datePublished = isoCalendarDate(
    job.officialPostedDate ?? job.reviewedDetails?.official_posted_date,
  );
  const article: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: organization ? `${postName} — ${organization}` : postName,
    mainEntityOfPage: url,
    author: { '@type': 'Organization', name: 'Hodivo', url: base.origin },
    publisher: { '@type': 'Organization', name: 'Hodivo', url: base.origin },
  };
  if (datePublished) article.datePublished = datePublished;
  return [article, breadcrumb];
}

export function publicPageMetadata(options: {
  title: string;
  description: string;
  pathname: string;
  origin?: string;
  absoluteTitle?: boolean;
  robots?: Metadata['robots'];
  detailShareImage?: boolean;
}): Metadata {
  const cleanTitle = stripBrandSuffix(options.title);
  const title: Metadata['title'] = options.absoluteTitle
    ? { absolute: options.title.trim() }
    : cleanTitle;
  const socialTitle = options.absoluteTitle
    ? options.title.trim()
    : `${cleanTitle} | Hodivo`;

  const resolvedOrigin =
    trustedPublicOrigin(options.origin, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  const url = new URL(options.pathname, resolvedOrigin).href;
  const image = {
    url: new URL(
      options.detailShareImage
        ? `${options.pathname}/share-image`
        : '/share-image',
      resolvedOrigin,
    ).href,
    width: 1200,
    height: 630,
    alt: options.detailShareImage
      ? cleanTitle
      : 'Hodivo — Indian government jobs discovery',
  };

  return {
    title,
    description: options.description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      title: socialTitle,
      description: options.description,
      url,
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description: options.description,
      images: [image],
    },
    ...(options.robots ? { robots: options.robots } : {}),
  };
}

// Tells search engines which site and social accounts belong to Hodivo.
// sameAs reuses the links visitors see, so the two cannot drift apart.
export function homePageJsonLd(
  origin?: string,
): Array<Record<string, unknown>> {
  const base =
    trustedPublicOrigin(origin, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Hodivo',
      url: base,
      logo: new URL('/icon.png', base).href,
      sameAs: COMMUNITY_PLATFORMS.map((item) => item.href),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Hodivo',
      url: base,
      publisher: { '@type': 'Organization', name: 'Hodivo', url: base },
    },
  ];
}

export function homeCatalogMetadata(
  rawSearchParams: Record<string, string | string[] | undefined>,
  origin?: string,
): Metadata {
  const displayValues: Record<string, readonly string[]> = {
    sort: ['newest'],
    layout: ['rows', 'cards'],
    recLayout: ['rows', 'cards'],
    recSort: ['soonest', 'furthest'],
  };
  const keys = Object.keys(rawSearchParams).filter((key) => {
    const value = rawSearchParams[key];
    if (value === undefined) return false;
    return !(typeof value === 'string' && displayValues[key]?.includes(value));
  });
  const rawPage = rawSearchParams.page;
  const pageValue = Array.isArray(rawPage) ? rawPage[0] : rawPage;
  const isPositiveIntPage =
    typeof pageValue === 'string' &&
    !Array.isArray(rawPage) &&
    /^[1-9]\d*$/.test(pageValue.trim());
  const pageNumber = isPositiveIntPage ? Number(pageValue) : null;
  const isSafePage =
    pageNumber !== null &&
    Number.isSafeInteger(pageNumber) &&
    pageNumber <= 10000;

  const isCleanRoot = keys.length === 0;
  const isCleanPaginatedPage =
    keys.length === 1 && keys[0] === 'page' && isSafePage && pageNumber > 1;

  if (isCleanRoot) {
    return publicPageMetadata({
      title: HOME_SEO_TITLE,
      description: HOME_SEO_DESCRIPTION,
      pathname: '/',
      origin,
      absoluteTitle: true,
    });
  }

  if (isCleanPaginatedPage && pageNumber !== null) {
    return publicPageMetadata({
      title: `Indian Government Jobs — Page ${pageNumber}`,
      description: `Browse page ${pageNumber} of live Indian government job notifications on Hodivo, with qualification routes, deadlines, vacancies, and official recruitment links.`,
      pathname: `/?page=${pageNumber}`,
      origin,
    });
  }

  return publicPageMetadata({
    title: HOME_SEO_TITLE,
    description: HOME_SEO_DESCRIPTION,
    pathname: '/',
    origin,
    absoluteTitle: true,
    robots: {
      index: false,
      follow: true,
    },
  });
}
