import {
  EducationLevel,
  PostGroup,
  type Prisma,
} from '../../generated/prisma/index.js';
import { isJobDepartmentLogoUrl } from '../../frontend/job-department-logo.js';
import { isEligibilityRules } from '../schemas/eligibility-rules.js';
import { slugifySegment } from './job-slug.js';
import {
  mergeCategoryWiseVacancies,
  mergeVacancyBreakdown,
  resolvePostVacancyFields,
  VacancyValidationError,
} from './vacancy-normalization.js';

export const MAX_IMPORT_ITEMS_PER_REQUEST = 500;

// Policy: Official links only — never store third-party/competitor job portals.
export const BLOCKED_AGGREGATOR_HOSTS = [
  'sarkariresult',
  'sarkariexam',
  'freejobalert',
  'rojgarresult',
  'bookofexams',
  'jagranjosh',
  'adda247',
  'testbook',
  'indgovtjobs',
  'fastjobsearchers',
  'fresherslive',
  'recruitment.guru',
  'careerpower',
  'shiksha',
  'collegedunia',
  'embibe',
];

export class ImportRequestError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export class ImportItemError extends Error {
  constructor(
    public readonly errorCode: string,
    message: string,
  ) {
    super(message);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isBlockedAggregatorUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    return BLOCKED_AGGREGATOR_HOSTS.some((blocked) => host.includes(blocked));
  } catch {
    const lower = url.toLowerCase();
    return BLOCKED_AGGREGATOR_HOSTS.some((blocked) => lower.includes(blocked));
  }
}

export function sanitizeOfficialUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (isBlockedAggregatorUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function sanitizeSourceName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name
    .replace(
      /^(sarkariresult|freejobalert|rojgarresult|jagranjosh|adda247|testbook)\s*:\s*/i,
      '',
    )
    .trim();
}

function toHttpsYoutube(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  return url.trim().replace(/^http:\/\//i, 'https://');
}

function isEmbeddableYoutubeUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      return /^[A-Za-z0-9_-]{11}$/.test(u.pathname.slice(1));
    }
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
      return false;
    }
    if (u.pathname === '/watch') {
      return /^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v') ?? '');
    }
    if (u.pathname === '/playlist') {
      return /^[A-Za-z0-9_-]{10,100}$/.test(u.searchParams.get('list') ?? '');
    }
    return false;
  } catch {
    return false;
  }
}

export function normalizeYoutubeList(
  list: unknown = [],
): Record<string, unknown>[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  for (const item of list) {
    if (!isRecord(item)) continue;
    const url = toHttpsYoutube(item.url);
    if (!url || !isEmbeddableYoutubeUrl(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({ ...item, url });
  }
  return out;
}

function asUnknownArray(value: unknown): unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

function asScalarText(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

export function normalizeOfficialSyllabus(syl: unknown): unknown {
  if (!syl) return null;
  if (Array.isArray(syl)) return syl as unknown[];
  if (isRecord(syl)) {
    const stage = Array.isArray(syl.examPattern)
      ? asUnknownArray(syl.examPattern)
          .map((p) =>
            typeof p === 'string'
              ? p
              : isRecord(p) && typeof p.stage === 'string'
                ? p.stage
                : null,
          )
          .filter(Boolean)
          .join(' → ')
      : null;
    const subjects = asUnknownArray(syl.subjects);
    return subjects.map((item) => {
      if (isRecord(item)) {
        return {
          stage: item.stage ?? stage,
          subject: asScalarText(item.subject),
          marks: item.marks != null ? asScalarText(item.marks) : null,
          topics: Array.isArray(item.topics)
            ? (item.topics as unknown[])
            : null,
        };
      }
      return {
        stage,
        subject: asScalarText(item),
        marks: null,
        topics: null,
      };
    });
  }
  return null;
}

export function normalizeHistoricalCutoffs(list: unknown = []): unknown[] {
  if (!Array.isArray(list)) return [];
  return asUnknownArray(list).map((item) => {
    if (!isRecord(item)) return item;
    if (isRecord(item.cutoffs)) return item;
    if (isRecord(item.cutoffsByCategory)) {
      const yearMatch =
        typeof item.examYear === 'string'
          ? item.examYear.match(/\b(20\d{2})\b/)
          : null;
      const examYear =
        typeof item.examYear === 'number'
          ? item.examYear
          : yearMatch
            ? Number(yearMatch[1])
            : null;
      const stageParts = [item.stage, item.zoneOrRegion].filter(Boolean);
      return {
        examYear,
        post: item.post ?? null,
        stage: stageParts.length ? stageParts.join(' — ') : null,
        isOfficial: Boolean(item.officialSourceNote),
        cutoffs: item.cutoffsByCategory,
        sourceUrl: item.sourceUrl ?? null,
        notes: item.officialSourceNote ?? item.notes ?? null,
      };
    }
    const cat = typeof item.category === 'string' ? item.category : 'UR';
    const marksText =
      item.marks !== undefined && item.marks !== null
        ? asScalarText(item.marks)
        : null;
    const outOfText = item.outOf != null ? asScalarText(item.outOf) : '';
    const score = marksText
      ? outOfText
        ? `${marksText} / ${outOfText}`
        : marksText
      : null;
    const examYear = typeof item.year === 'number' ? item.year : null;
    const notesParts = [
      typeof item.year === 'string' ? item.year : null,
      typeof item.source === 'string' ? item.source : null,
    ].filter(Boolean);
    return {
      examYear,
      post: item.post ?? null,
      stage: item.stage ?? null,
      isOfficial: false,
      cutoffs: score ? { [cat]: score } : null,
      notes: notesParts.length ? notesParts.join(' — ') : null,
    };
  });
}

export function mergeReviewedDetails(
  existing: unknown = {},
  incoming: Record<string, unknown> = {},
  overwriteScalars = false,
  options?: { allowVacancyOverwrite?: boolean },
): Prisma.InputJsonObject {
  const allowVacancyOverwrite = options?.allowVacancyOverwrite ?? false;
  const base: Record<string, unknown> = isRecord(existing)
    ? { ...existing }
    : {};
  for (const [k, v] of Object.entries(incoming)) {
    if (v === null || v === undefined) continue;
    if (k === 'youtube_resources') {
      base[k] = normalizeYoutubeList([
        ...asUnknownArray(base[k]),
        ...asUnknownArray(v),
      ]);
    } else if (k === 'official_syllabus') {
      if (!Array.isArray(base[k]) || base[k].length === 0) {
        base[k] = v;
      }
    } else if (k === 'historical_cutoffs') {
      const ex = asUnknownArray(base[k]);
      const inc = asUnknownArray(v);
      const exHasStructured = ex.some(
        (x) => isRecord(x) && isRecord(x.cutoffs),
      );
      const incHasStructured = inc.some(
        (x) => isRecord(x) && isRecord(x.cutoffs),
      );
      if (inc.length > ex.length || (!exHasStructured && incHasStructured)) {
        base[k] = inc;
      }
    } else if (k === 'category_wise_vacancies') {
      base[k] = mergeCategoryWiseVacancies(base[k], v, allowVacancyOverwrite);
    } else if (k === 'vacancy_breakdown') {
      base[k] = mergeVacancyBreakdown(base[k], v, allowVacancyOverwrite);
    } else if (
      overwriteScalars ||
      base[k] === undefined ||
      base[k] === null ||
      base[k] === ''
    ) {
      base[k] = v;
    }
  }
  return base as Prisma.InputJsonObject;
}

export function buildReviewedDetails(
  bundle: Record<string, unknown>,
  post: Record<string, unknown>,
  postIndex: number,
): Record<string, unknown> {
  const src = isRecord(bundle.source) ? bundle.source : {};
  const enr = isRecord(bundle.enrichment) ? bundle.enrichment : {};
  const rd = isRecord(bundle.researchDetails) ? bundle.researchDetails : {};
  const existingRd = isRecord(post.reviewedDetails) ? post.reviewedDetails : {};
  const postResList = asUnknownArray(enr.postResources);
  const matchedPostRes =
    postResList.find((r) => isRecord(r) && r.postIndex === postIndex) ??
    postResList[0];
  const postRes = isRecord(matchedPostRes) ? matchedPostRes : {};

  const rawSyllabus =
    (Array.isArray(existingRd.official_syllabus) &&
    existingRd.official_syllabus.length > 0
      ? (existingRd.official_syllabus as unknown[])
      : null) ??
    postRes.officialSyllabus ??
    enr.officialSyllabus ??
    null;
  const officialSyllabus = normalizeOfficialSyllabus(rawSyllabus);
  const youtubeResources = normalizeYoutubeList([
    ...asUnknownArray(existingRd.youtube_resources),
    ...asUnknownArray(postRes.youtubeResources),
    ...asUnknownArray(enr.youtubeResources),
  ]);
  const rawCutoffs = [
    ...asUnknownArray(existingRd.historical_cutoffs),
    ...asUnknownArray(postRes.historicalCutoffs),
    ...asUnknownArray(enr.historicalCutoffs),
  ];
  const historicalCutoffs = normalizeHistoricalCutoffs(rawCutoffs);
  const syllabusExamPattern =
    isRecord(rawSyllabus) && Array.isArray(rawSyllabus.examPattern)
      ? asUnknownArray(rawSyllabus.examPattern)
      : null;
  const selectionProcess =
    existingRd.selection_process ??
    rd.selectionProcess ??
    (syllabusExamPattern
      ? syllabusExamPattern
          .map((p) =>
            typeof p === 'string'
              ? p
              : isRecord(p) && typeof p.stage === 'string'
                ? p.stage
                : null,
          )
          .filter(Boolean)
      : null);

  const totalPostsInBundle = Array.isArray(bundle.posts)
    ? bundle.posts.length
    : 1;
  let resolvedVacancies: ReturnType<typeof resolvePostVacancyFields>;
  try {
    resolvedVacancies = resolvePostVacancyFields({
      postVacancies: post.vacancies,
      reviewedDetails: existingRd,
      researchDetails: rd,
      postIndex,
      totalPostsInBundle,
    });
  } catch (err) {
    if (err instanceof VacancyValidationError) {
      throw new ImportItemError(err.code, err.message);
    }
    throw err;
  }

  const rdAudience = asUnknownArray(rd.audienceClassification);
  const audienceClassification = Array.isArray(rd.audienceClassification)
    ? (rdAudience.find((a) => isRecord(a) && a.postIndex === postIndex) ??
      rdAudience[0] ??
      null)
    : null;

  return {
    ...existingRd,
    post_name: post.postName,
    recruiting_body:
      existingRd.recruiting_body ?? post.organization ?? src.name,
    post_group: existingRd.post_group ?? post.postGroup ?? null,
    pay_level: existingRd.pay_level ?? post.payLevel ?? null,
    pay: existingRd.pay ?? rd.pay ?? null,
    min_age: existingRd.min_age ?? post.minAge ?? null,
    max_age: existingRd.max_age ?? post.maxAge ?? null,
    vacancies: resolvedVacancies.vacancies,
    category_wise_vacancies: resolvedVacancies.categoryWiseVacancies,
    application_last_date:
      existingRd.application_last_date ??
      post.applicationLastDate ??
      rd.applicationLastDate ??
      null,
    official_posted_date:
      existingRd.official_posted_date ??
      post.officialPostedDate ??
      rd.officialPostedDate ??
      rd.officialPublicationDate ??
      src.officialJobPublicationDate ??
      src.officialPublicationDate ??
      null,
    application_start_date:
      existingRd.application_start_date ?? rd.applicationStartDate ?? null,
    age_as_on_date: existingRd.age_as_on_date ?? post.ageAsOnDate ?? null,
    education_required:
      existingRd.education_required ?? post.educationRequired ?? null,
    min_education_level:
      existingRd.min_education_level ?? post.minEducationLevel ?? null,
    min_marks_percent:
      existingRd.min_marks_percent ?? post.minMarksPercent ?? null,
    category_relaxation_applies:
      existingRd.category_relaxation_applies ??
      post.categoryRelaxationApplies ??
      null,
    category_relaxation_rules:
      existingRd.category_relaxation_rules ??
      post.categoryRelaxationRules ??
      null,
    advertisement_number:
      existingRd.advertisement_number ??
      post.advertisementNumber ??
      rd.advertisementNumber ??
      src.advertisementNumber ??
      null,
    post_code: existingRd.post_code ?? post.postCode ?? null,
    fresher_eligibility_status:
      existingRd.fresher_eligibility_status ??
      rd.fresherEligibilityStatus ??
      null,
    locations: existingRd.locations ?? rd.locations ?? null,
    domicile_requirement:
      existingRd.domicile_requirement ?? rd.domicileRequirement ?? null,
    employment_type: existingRd.employment_type ?? rd.employmentType ?? null,
    fee_rules: existingRd.fee_rules ?? rd.feeRules ?? null,
    payment_methods: existingRd.payment_methods ?? rd.paymentMethods ?? null,
    selection_process: selectionProcess,
    merit_rule: existingRd.merit_rule ?? rd.meritRule ?? null,
    exam_pattern: existingRd.exam_pattern ?? rd.examPattern ?? null,
    documents_required:
      existingRd.documents_required ?? rd.documentsRequired ?? null,
    application_steps:
      existingRd.application_steps ?? rd.applicationSteps ?? null,
    application_instructions:
      existingRd.application_instructions ?? rd.applicationInstructions ?? null,
    vacancy_breakdown: resolvedVacancies.vacancyBreakdown,
    reader_summary: existingRd.reader_summary ?? enr.readerSummary ?? null,
    official_syllabus: officialSyllabus,
    youtube_resources: youtubeResources,
    historical_cutoffs: historicalCutoffs,
    audience_classification:
      existingRd.audience_classification ?? audienceClassification,
    official_site_url:
      sanitizeOfficialUrl(
        existingRd.official_site_url ?? src.officialSiteUrl,
      ) ?? null,
    apply_url:
      sanitizeOfficialUrl(existingRd.apply_url ?? src.applyUrl) ?? null,
  };
}

export function extractNoticeAdvertisementNumber(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withoutTrailingParen = trimmed.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return withoutTrailingParen || trimmed;
}

export function isStubPost(post: Record<string, unknown>): boolean {
  const edu =
    typeof post.educationRequired === 'string'
      ? post.educationRequired.trim()
      : '';
  return (
    post.vacancies == null &&
    post.applicationLastDate == null &&
    !edu &&
    post.minAge == null &&
    post.maxAge == null
  );
}

export function parseResearchedDate(val: unknown): Date | null | 'invalid' {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val !== 'string') return 'invalid';
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== trimmed
    ) {
      return 'invalid';
    }
    return parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? 'invalid' : parsed;
}

export interface FlattenedImportItem {
  itemIndex: number;
  bundleIndex: number;
  postIndex: number | null;
  bundle: unknown;
  post: unknown;
  preError?: ImportItemError;
}

export interface ValidatedImportItem {
  sourceName: string;
  sourceUrl: string;
  officialSiteUrl: string | null;
  applyUrl: string | null;
  notificationPdfUrl: string | null;
  advertisementNumber: string | null;
  targetSlug: string | null;
  targetPostId: string | null;
  postName: string;
  seoTitle?: string | null;
  departmentLogoPath?: string | null;
  postCode: string | null;
  examKey: string | null;
  organization: string | null;
  postGroup: PostGroup | null;
  payLevel: string | null;
  minAge: number | null;
  maxAge: number | null;
  vacancies: number | null;
  applicationLastDate: Date | null;
  officialPostedDate: Date | null;
  ageAsOnDate: Date | null;
  educationRequired: string | null;
  minEducationLevel: EducationLevel | null;
  minMarksPercent: number | null;
  categoryRelaxationApplies: boolean | null;
  categoryRelaxationRules: Prisma.InputJsonValue | null;
  eligibilityRules: Prisma.InputJsonValue | null;
  reviewedDetails: Record<string, unknown>;
  reviewNote: string;
}

export function extractImportBundles(body: unknown): {
  bundles: unknown[];
  allowEmpty: boolean;
} {
  let rawBundles: unknown[] | null = null;
  let allowEmpty = false;

  if (Array.isArray(body)) {
    rawBundles = body;
  } else if (isRecord(body)) {
    allowEmpty = body.allowEmpty === true;
    if (Array.isArray(body.items)) {
      rawBundles = asUnknownArray(body.items);
    } else if (Array.isArray(body.bundles)) {
      rawBundles = asUnknownArray(body.bundles);
    } else if (
      Array.isArray(body.currentlyOpenVerifiedRecruitments) ||
      Array.isArray(body.applicationsNotYetOpen)
    ) {
      rawBundles = [
        ...asUnknownArray(body.currentlyOpenVerifiedRecruitments),
        ...asUnknownArray(body.applicationsNotYetOpen),
      ];
    }
  }

  if (!rawBundles) {
    throw new ImportRequestError(
      400,
      'Request body must be an array of job bundles or an object containing items/bundles.',
    );
  }
  if (rawBundles.length === 0) {
    throw new ImportRequestError(
      400,
      'Import payload must include at least one job bundle.',
    );
  }
  return { bundles: rawBundles, allowEmpty };
}

export function flattenImportItems(bundles: unknown[]): FlattenedImportItem[] {
  const items: FlattenedImportItem[] = [];
  let itemIndex = 0;

  for (let bundleIndex = 0; bundleIndex < bundles.length; bundleIndex += 1) {
    const bundle = bundles[bundleIndex];
    if (!isRecord(bundle)) {
      items.push({
        itemIndex: itemIndex++,
        bundleIndex,
        postIndex: null,
        bundle,
        post: null,
        preError: new ImportItemError(
          'invalid_bundle',
          'Bundle must be an object with source and posts.',
        ),
      });
      continue;
    }
    if (!Array.isArray(bundle.posts) || bundle.posts.length === 0) {
      items.push({
        itemIndex: itemIndex++,
        bundleIndex,
        postIndex: null,
        bundle,
        post: null,
        preError: new ImportItemError(
          'invalid_bundle_posts',
          'Bundle posts must be a non-empty array.',
        ),
      });
      continue;
    }
    for (let postIndex = 0; postIndex < bundle.posts.length; postIndex += 1) {
      items.push({
        itemIndex: itemIndex++,
        bundleIndex,
        postIndex,
        bundle,
        post: bundle.posts[postIndex],
      });
    }
  }

  if (items.length === 0) {
    throw new ImportRequestError(
      400,
      'Import payload must contain at least one job item.',
    );
  }
  if (items.length > MAX_IMPORT_ITEMS_PER_REQUEST) {
    throw new ImportRequestError(
      400,
      `Import batch exceeds maximum of ${MAX_IMPORT_ITEMS_PER_REQUEST} items per request.`,
    );
  }
  return items;
}

function validateNullableInt(
  value: unknown,
  field: string,
  min: number,
  max: number,
): number | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new ImportItemError(
      `invalid_${field}`,
      `${field} must be an integer between ${min} and ${max}.`,
    );
  }
  return value;
}

function validateOptionalString(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== 'string' ||
    value.length > maxLength ||
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    throw new ImportItemError(
      `invalid_${field}`,
      `${field} must be single-line text of at most ${maxLength} characters.`,
    );
  }
  const trimmed = value.trim();
  return trimmed || null;
}

export function normalizeOptionalExamKey(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (
    typeof raw !== 'string' ||
    raw.length > 128 ||
    /[\u0000-\u001f\u007f]/u.test(raw)
  ) {
    throw new ImportItemError(
      'invalid_exam_key',
      'examKey must be single-line text of at most 128 characters.',
    );
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = slugifySegment(trimmed);
  if (!normalized || normalized.length > 128) {
    throw new ImportItemError(
      'invalid_exam_key',
      'examKey must contain alphanumeric characters and normalize to at most 128 characters.',
    );
  }
  return normalized;
}

export function validateImportItem(
  item: FlattenedImportItem,
  allowEmpty: boolean,
): ValidatedImportItem {
  if (item.preError) throw item.preError;
  if (!isRecord(item.bundle)) {
    throw new ImportItemError(
      'missing_source',
      'Bundle must include a source object.',
    );
  }
  const bundle = item.bundle;
  const src = bundle.source;
  if (!isRecord(src)) {
    throw new ImportItemError(
      'missing_source',
      'Bundle must include a source object.',
    );
  }
  const post = item.post;
  if (!isRecord(post) || item.postIndex === null) {
    throw new ImportItemError('invalid_post', 'Post item must be an object.');
  }

  const rd = isRecord(bundle.researchDetails) ? bundle.researchDetails : {};

  const sourceName = sanitizeSourceName(src.name);
  if (
    !sourceName ||
    sourceName.length > 256 ||
    /[\u0000-\u001f\u007f]/u.test(sourceName)
  ) {
    throw new ImportItemError(
      'invalid_source_name',
      'source.name is required and must be valid single-line text.',
    );
  }

  const officialSiteUrl = sanitizeOfficialUrl(src.officialSiteUrl);
  const applyUrl = sanitizeOfficialUrl(src.applyUrl);
  const notificationPdfUrl = sanitizeOfficialUrl(src.notificationPdfUrl);
  const directUrl = sanitizeOfficialUrl(src.url);

  if (typeof src.url === 'string' && src.url.trim() && !directUrl) {
    if (isBlockedAggregatorUrl(src.url)) {
      throw new ImportItemError(
        'blocked_aggregator_url',
        'source.url points to a blocked third-party aggregator.',
      );
    }
    throw new ImportItemError(
      'invalid_source_url',
      'source.url must be a valid HTTP(S) URL without credentials.',
    );
  }

  const sourceUrl =
    directUrl ?? officialSiteUrl ?? applyUrl ?? notificationPdfUrl;
  if (!sourceUrl) {
    throw new ImportItemError(
      'missing_official_url',
      'At least one official HTTP(S) source URL is required.',
    );
  }

  const targetSlug = validateOptionalString(post.targetSlug, 'targetSlug', 200);
  const targetPostId = validateOptionalString(
    post.targetPostId,
    'targetPostId',
    64,
  );

  const postName = validateOptionalString(post.postName, 'postName', 300);
  if (!postName) {
    throw new ImportItemError(
      'invalid_post_name',
      'postName must be a non-empty string.',
    );
  }

  if (!allowEmpty && !targetSlug && !targetPostId && isStubPost(post)) {
    throw new ImportItemError(
      'empty_stub_post',
      'Empty stub post missing vacancies, deadline, education, and age limits.',
    );
  }

  const seoTitle =
    post.seoTitle === undefined
      ? undefined
      : validateOptionalString(post.seoTitle, 'seoTitle', 200);
  if (
    post.seoTitle !== undefined &&
    post.seoTitle !== null &&
    seoTitle === null
  ) {
    throw new ImportItemError(
      'invalid_seoTitle',
      'seoTitle must contain text or be null.',
    );
  }
  const departmentLogoPath = post.departmentLogoPath;
  if (
    departmentLogoPath != null &&
    !isJobDepartmentLogoUrl(departmentLogoPath)
  ) {
    throw new ImportItemError(
      'invalid_department_logo',
      'departmentLogoPath must refer to a reviewed image under /job-logos/ or an HTTPS URL.',
    );
  }

  const minAge = validateNullableInt(post.minAge, 'minAge', 0, 100);
  const maxAge = validateNullableInt(post.maxAge, 'maxAge', 0, 100);
  if (minAge !== null && maxAge !== null && minAge > maxAge) {
    throw new ImportItemError(
      'invalid_age_range',
      'minAge cannot exceed maxAge.',
    );
  }

  const vacancies = validateNullableInt(
    post.vacancies,
    'vacancies',
    0,
    10_000_000,
  );

  let minMarksPercent: number | null = null;
  if (post.minMarksPercent !== undefined && post.minMarksPercent !== null) {
    if (
      typeof post.minMarksPercent !== 'number' ||
      !Number.isFinite(post.minMarksPercent) ||
      post.minMarksPercent < 0 ||
      post.minMarksPercent > 100
    ) {
      throw new ImportItemError(
        'invalid_min_marks_percent',
        'minMarksPercent must be a number between 0 and 100.',
      );
    }
    minMarksPercent = post.minMarksPercent;
  }

  let postGroup: PostGroup | null = null;
  if (post.postGroup !== undefined && post.postGroup !== null) {
    const matchedGroup = Object.values(PostGroup).find(
      (g) => g === post.postGroup,
    );
    if (!matchedGroup) {
      throw new ImportItemError(
        'invalid_post_group',
        'postGroup must be one of A, B, C, or D.',
      );
    }
    postGroup = matchedGroup;
  }

  let minEducationLevel: EducationLevel | null = null;
  if (post.minEducationLevel !== undefined && post.minEducationLevel !== null) {
    const matchedLevel = Object.values(EducationLevel).find(
      (l) => l === post.minEducationLevel,
    );
    if (!matchedLevel) {
      throw new ImportItemError(
        'invalid_min_education_level',
        'minEducationLevel is not a valid EducationLevel enum.',
      );
    }
    minEducationLevel = matchedLevel;
  }

  if (
    post.categoryRelaxationApplies !== undefined &&
    post.categoryRelaxationApplies !== null &&
    typeof post.categoryRelaxationApplies !== 'boolean'
  ) {
    throw new ImportItemError(
      'invalid_category_relaxation_applies',
      'categoryRelaxationApplies must be a boolean or null.',
    );
  }

  if (
    post.eligibilityRules !== undefined &&
    post.eligibilityRules !== null &&
    !isEligibilityRules(post.eligibilityRules)
  ) {
    throw new ImportItemError(
      'invalid_eligibility_rules',
      'eligibilityRules does not match the required schema.',
    );
  }

  const applicationLastDate = parseResearchedDate(post.applicationLastDate);
  if (applicationLastDate === 'invalid') {
    throw new ImportItemError(
      'invalid_application_last_date',
      'applicationLastDate must be a valid calendar date.',
    );
  }

  const rawOfficialDate =
    post.officialPostedDate ??
    rd.officialPostedDate ??
    rd.officialPublicationDate ??
    src.officialJobPublicationDate ??
    src.officialPublicationDate;
  const officialPostedDate = parseResearchedDate(rawOfficialDate);
  if (officialPostedDate === 'invalid') {
    throw new ImportItemError(
      'invalid_official_posted_date',
      'officialPostedDate must be a valid calendar date.',
    );
  }

  const ageAsOnDate = parseResearchedDate(post.ageAsOnDate);
  if (ageAsOnDate === 'invalid') {
    throw new ImportItemError(
      'invalid_age_as_on_date',
      'ageAsOnDate must be a valid calendar date.',
    );
  }

  const organization = validateOptionalString(
    post.organization,
    'organization',
    200,
  );
  const rawExamKey = post.examKey !== undefined ? post.examKey : rd.examKey;
  const examKey = normalizeOptionalExamKey(rawExamKey);
  const payLevel = validateOptionalString(post.payLevel, 'payLevel', 120);
  const educationRequired =
    typeof post.educationRequired === 'string' &&
    post.educationRequired.trim() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(
      post.educationRequired,
    )
      ? post.educationRequired.trim()
      : null;

  const reviewedDetails = buildReviewedDetails(bundle, post, item.postIndex);
  if (
    parseResearchedDate(reviewedDetails.application_last_date) === 'invalid'
  ) {
    throw new ImportItemError(
      'invalid_application_last_date',
      'applicationLastDate must be a valid calendar date.',
    );
  }
  const advertisementNumber =
    extractNoticeAdvertisementNumber(
      rd.advertisementNumber ??
        src.advertisementNumber ??
        post.advertisementNumber ??
        reviewedDetails.advertisement_number,
    ) ?? null;
  const postCode =
    typeof reviewedDetails.post_code === 'string' &&
    reviewedDetails.post_code.trim()
      ? reviewedDetails.post_code.trim()
      : null;
  const reviewNote =
    validateOptionalString(post.reviewNote, 'reviewNote', 1500) ??
    'Imported via /api/admin/import-jobs';

  return {
    sourceName,
    sourceUrl,
    officialSiteUrl,
    applyUrl,
    notificationPdfUrl,
    advertisementNumber,
    targetSlug,
    targetPostId,
    postName,
    seoTitle,
    departmentLogoPath,
    postCode,
    examKey,
    organization,
    postGroup,
    payLevel,
    minAge,
    maxAge,
    vacancies:
      typeof reviewedDetails.vacancies === 'number'
        ? reviewedDetails.vacancies
        : vacancies,
    applicationLastDate,
    officialPostedDate,
    ageAsOnDate,
    educationRequired,
    minEducationLevel,
    minMarksPercent,
    categoryRelaxationApplies:
      typeof post.categoryRelaxationApplies === 'boolean'
        ? post.categoryRelaxationApplies
        : null,
    categoryRelaxationRules: isRecord(post.categoryRelaxationRules)
      ? (post.categoryRelaxationRules as Prisma.InputJsonObject)
      : null,
    eligibilityRules:
      post.eligibilityRules !== undefined && post.eligibilityRules !== null
        ? post.eligibilityRules
        : null,
    reviewedDetails,
    reviewNote,
  };
}
