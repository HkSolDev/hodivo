import { collectCorporatePaths } from '../lib/corporate/sitemap';
import { collectPrepPaths } from '../lib/prep/sitemap';
import { RESIZE_PATH } from '../lib/prepare-file/seo';
import { evaluateMockTestSetEligibility } from '../lib/seo-registry';
import { connection } from 'next/server';
import type { MetadataRoute } from 'next';
import type { JobsApiResponse } from '../components/jobs/catalogue-grid';
import type { PublicJobItem } from '../components/jobs/job-card';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  isSafeJobId,
  jobShareUrl,
  trustedPublicOrigin,
} from '../components/jobs/job-sharing';
import { JOB_HUBS, hubListFilters, hubPath } from '../components/jobs/job-hubs';
import { jobSearchParams } from '@/frontend/public-job-filters';
import {
  isValidPaperSlugSegment,
  type PaperHubResponse,
  type PaperHubSummaryItem,
} from '../components/papers/papers-data';
import {
  fetchExamUpdates,
  isValidExamUpdateSlug,
} from '../components/exam-updates/exam-updates-data';
import { openPaperSlug } from '../components/papers/paper-hub-order';

const SITEMAP_PAGE_SIZE = 100;
const SITEMAP_MAX_PAGES = 100;
const SITEMAP_PAGE_BATCH = 3;
const MOCK_EXAM_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_DATE_PREFIX_PATTERN = /^(\d{4}-\d{2}-\d{2})/;

const indiaFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function sitemapIndiaDateKey(now = new Date()): string {
  const parts = indiaFormatter.formatToParts(now);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new Error('Could not format India calendar date for sitemap.');
  }
  return `${year}-${month}-${day}`;
}

export function isSitemapEligibleJob(
  job: PublicJobItem,
  now = new Date(),
): boolean {
  if (!job || typeof job.id !== 'string' || !isSafeJobId(job.id)) {
    return false;
  }
  if (typeof job.postName !== 'string' || !job.postName.trim()) {
    return false;
  }
  if (!job.applicationLastDate || typeof job.applicationLastDate !== 'string') {
    return false;
  }
  const match = ISO_DATE_PREFIX_PATTERN.exec(job.applicationLastDate.trim());
  if (!match) {
    return false;
  }
  const deadlineDateKey = match[1];
  const todayKey = sitemapIndiaDateKey(now);
  return deadlineDateKey >= todayKey;
}

export function buildSitemapEntries(
  jobs: PublicJobItem[],
  options: {
    origin?: string;
    now?: Date;
    modifiedByPath?: ReadonlyMap<string, string>;
    hubSlugs?: string[];
    paperHubs?: PaperHubSummaryItem[];
    paperPaths?: string[];
    examUpdatePaths?: string[];
    corporatePaths?: string[];
    prepPaths?: string[];
    mockTestExamKeys?: string[];
    mockTestSetPaths?: string[];
  } = {},
): MetadataRoute.Sitemap {
  const baseOrigin =
    trustedPublicOrigin(options.origin ?? process.env.SITE_URL, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  const now = options.now ?? new Date();
  const modifiedByPath = new Map(options.modifiedByPath);

  const staticEntries: MetadataRoute.Sitemap = [
    { url: new URL('/', baseOrigin).href },
    { url: new URL('/jobs', baseOrigin).href },
    { url: new URL('/jobs/closed', baseOrigin).href },
    { url: new URL('/papers', baseOrigin).href },
    { url: new URL('/mock-tests', baseOrigin).href },
    { url: new URL('/how-it-works', baseOrigin).href },
    { url: new URL('/about', baseOrigin).href },
    { url: new URL('/contact', baseOrigin).href },
    { url: new URL('/advertise', baseOrigin).href },
    { url: new URL('/privacy', baseOrigin).href },
    { url: new URL('/terms', baseOrigin).href },
    { url: new URL('/typing', baseOrigin).href },
    { url: new URL('/typing/exam', baseOrigin).href },
    { url: new URL('/typing/leaderboard', baseOrigin).href },
    { url: new URL(RESIZE_PATH, baseOrigin).href },
  ];

  const seenUrls = new Set<string>(staticEntries.map((entry) => entry.url));
  const eligibleJobs: PublicJobItem[] = [];
  const jobUrls: string[] = [];

  for (const job of jobs) {
    if (!isSitemapEligibleJob(job, now)) {
      continue;
    }
    eligibleJobs.push(job);
    const url = jobShareUrl(job.id.trim(), baseOrigin, job.slug);
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      jobUrls.push(url);
      // Only a stored date: a made-up or build-time one teaches crawlers to
      // ignore lastmod on every page.
      if (typeof job.lastUpdatedAt === 'string') {
        modifiedByPath.set(new URL(url).pathname, job.lastUpdatedAt);
      }
    }
  }

  const hubUrls: string[] = [];
  for (const slug of options.hubSlugs ?? []) {
    const url = new URL(hubPath(slug), baseOrigin).href;
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      hubUrls.push(url);
    }
  }

  const paperUrls: string[] = [];
  for (const hub of options.paperHubs ?? []) {
    if (!hub.examKey || hub.paperCount <= 0) continue;
    const url = new URL(`/papers/${hub.examKey}`, baseOrigin).href;
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      paperUrls.push(url);
    }
  }
  for (const path of options.paperPaths ?? []) {
    const url = new URL(path, baseOrigin).href;
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      paperUrls.push(url);
    }
  }

  jobUrls.sort((a, b) => a.localeCompare(b));
  paperUrls.sort((a, b) => a.localeCompare(b));

  const examUpdateUrls: string[] = [];
  for (const path of options.examUpdatePaths ?? []) {
    if (path !== '/exam-updates' && !path.startsWith('/exam-updates/')) {
      continue;
    }
    const url = new URL(path, baseOrigin).href;
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      examUpdateUrls.push(url);
    }
  }
  examUpdateUrls.sort((a, b) => a.localeCompare(b));

  const corporateUrls: string[] = [];
  for (const path of options.corporatePaths ?? []) {
    if (
      path !== '/corporate/jobs' &&
      path !== '/corporate/prepare' &&
      !path.startsWith('/corporate/jobs/') &&
      !path.startsWith('/corporate/prepare/')
    ) {
      continue;
    }
    const url = new URL(path, baseOrigin).href;
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      corporateUrls.push(url);
    }
  }
  corporateUrls.sort((a, b) => a.localeCompare(b));

  const prepUrls = (options.prepPaths ?? []).map(
    (path) => new URL(path, baseOrigin).href,
  );

  const mockTestUrls: string[] = [];
  for (const examKey of options.mockTestExamKeys ?? []) {
    if (!examKey || !MOCK_EXAM_KEY.test(examKey)) continue;
    const url = new URL(`/mock-tests/${examKey}`, baseOrigin).href;
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      mockTestUrls.push(url);
    }
  }
  for (const path of options.mockTestSetPaths ?? []) {
    if (!path.startsWith('/mock-tests/')) continue;
    const url = new URL(path, baseOrigin).href;
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      mockTestUrls.push(url);
    }
  }
  mockTestUrls.sort((a, b) => a.localeCompare(b));

  // A wrong date teaches crawlers to ignore lastmod, so omit it when unsure.
  function detailEntry(url: string): MetadataRoute.Sitemap[number] {
    const date = modifiedByPath.get(new URL(url).pathname);
    return typeof date === 'string' && Number.isFinite(Date.parse(date))
      ? { url, lastModified: date }
      : { url };
  }

  return [
    ...staticEntries,
    ...hubUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...mockTestUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...paperUrls.map(detailEntry),
    ...examUpdateUrls.map(detailEntry),
    ...corporateUrls.map(detailEntry),
    ...prepUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...jobUrls.map(detailEntry),
  ];
}

async function fetchSitemapJobsPage(
  backendUrl: string,
  page: number,
  fetchImpl: typeof fetch,
): Promise<JobsApiResponse> {
  const url = `${backendUrl}/api/jobs?sort=soonest&page=${page}&pageSize=${SITEMAP_PAGE_SIZE}`;
  const res = await fetchImpl(url, {
    next: { revalidate: 3600 },
  });
  if (!res.ok) {
    throw new Error(
      `Sitemap upstream /api/jobs failed with status ${res.status}`,
    );
  }
  const body = (await res.json()) as JobsApiResponse;
  if (!body || !Array.isArray(body.data)) {
    throw new Error('Sitemap upstream /api/jobs returned an invalid payload.');
  }
  if (body.freshnessUnconfirmed) {
    throw new Error('Sitemap refused unconfirmed stale catalogue data.');
  }
  return body;
}

async function collectExamUpdatePaths(
  backendUrl: string,
  fetchImpl: typeof fetch,
  modifiedByPath: Map<string, string>,
): Promise<string[]> {
  const paths: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < SITEMAP_MAX_PAGES; page += 1) {
    const result = await fetchExamUpdates(
      { limit: SITEMAP_PAGE_SIZE, cursor, includeArchived: true },
      fetchImpl,
      backendUrl,
    );
    if (!result) throw new Error('Sitemap failed to load exam updates.');
    for (const update of result.items) {
      if (!isValidExamUpdateSlug(update.slug)) continue;
      const path = `/exam-updates/${update.slug}`;
      paths.push(path);
      // Not updatedAt: re-imports and replica sync bump it with no content change.
      if (update.publishedAt) modifiedByPath.set(path, update.publishedAt);
    }
    if (!result.nextCursor) break;
    if (result.nextCursor === cursor || page + 1 === SITEMAP_MAX_PAGES)
      throw new Error('Incomplete exam update pagination.');
    cursor = result.nextCursor;
  }
  if (paths.length > 0) paths.unshift('/exam-updates');
  return paths;
}

export async function generateSitemap(
  options: {
    origin?: string;
    backendUrl?: string;
    now?: Date;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<MetadataRoute.Sitemap> {
  const backendUrl =
    options.backendUrl ||
    process.env.BACKEND_INTERNAL_URL ||
    'http://127.0.0.1:8081';
  const fetchImpl = options.fetchImpl ?? fetch;

  const firstPage = await fetchSitemapJobsPage(backendUrl, 1, fetchImpl);
  if (firstPage.designReview) {
    return buildSitemapEntries([], {
      origin: options.origin,
      now: options.now,
    });
  }

  const allJobs: PublicJobItem[] = [...firstPage.data];
  const totalPages = Math.min(
    Math.max(1, Number(firstPage.pagination?.totalPages) || 1),
    SITEMAP_MAX_PAGES,
  );

  for (let page = 2; page <= totalPages; page += SITEMAP_PAGE_BATCH) {
    const length = Math.min(SITEMAP_PAGE_BATCH, totalPages - page + 1);
    const pages = await Promise.all(
      Array.from({ length }, (_, offset) =>
        fetchSitemapJobsPage(backendUrl, page + offset, fetchImpl),
      ),
    );
    if (pages.some((entry) => entry.designReview)) {
      return buildSitemapEntries([], {
        origin: options.origin,
        now: options.now,
      });
    }
    for (const entry of pages) allJobs.push(...entry.data);
  }

  // Throws rather than skips: a 500 gets retried by crawlers, while a 200 that
  // is missing a section looks complete. One bad record is still only skipped.
  async function fetchCatalogue(path: string, goneBody?: object) {
    const response = await fetchImpl(backendUrl + path, {
      next: { revalidate: 3600 },
    });
    // An exam removed since its list was read is gone, not an outage.
    if (response.status === 404 && goneBody)
      return goneBody as Record<string, unknown>;
    if (!response.ok)
      throw new Error(
        `Sitemap upstream ${path} failed with status ${response.status}`,
      );
    return response.json() as Promise<Record<string, unknown>>;
  }

  const modifiedByPath = new Map<string, string>();
  const paperHubs: PaperHubSummaryItem[] = [];
  const paperPaths: string[] = [];
  const { hubs } = await fetchCatalogue('/api/papers');
  if (!Array.isArray(hubs)) throw new Error('Invalid paper hubs.');
  for (const hub of hubs) {
    if (
      typeof hub?.examKey !== 'string' ||
      !isValidPaperSlugSegment(hub.examKey) ||
      !Number.isInteger(hub.paperCount) ||
      hub.paperCount <= 0
    )
      continue;
    paperHubs.push(hub);
    const { papers } = await fetchCatalogue(`/api/papers/${hub.examKey}`, {
      papers: [],
    });
    if (!Array.isArray(papers)) throw new Error('Invalid paper list.');
    const valid = (papers as PaperHubResponse['papers']).filter(
      (paper) =>
        paper?.examKey === hub.examKey &&
        typeof paper.slug === 'string' &&
        isValidPaperSlugSegment(paper.slug),
    );
    // Only the open paper is indexable; the others ask for sign-in.
    const slug = openPaperSlug(valid);
    const open = valid.find((paper) => paper.slug === slug);
    if (open) {
      const path = `/papers/${open.examKey}/${open.slug}`;
      paperPaths.push(path);
      if (open.updatedAt) modifiedByPath.set(path, open.updatedAt);
    }
  }

  const mockTestExamKeys: string[] = [];
  const mockTestSetPaths: string[] = [];
  const { exams } = await fetchCatalogue('/api/mock-tests');
  if (!Array.isArray(exams)) throw new Error('Invalid mock test exams.');
  for (const exam of exams) {
    if (typeof exam?.examKey !== 'string') continue;
    const examKey = exam.examKey.trim();
    if (
      !MOCK_EXAM_KEY.test(examKey) ||
      (typeof exam.questionCount === 'number' && exam.questionCount <= 0)
    )
      continue;
    mockTestExamKeys.push(examKey);
    const body = await fetchCatalogue(`/api/mock-tests/${examKey}`, {
      sourcePapers: [],
      sections: [],
      topics: [],
    });
    for (const [kind, sets] of [
      ['paper', body.sourcePapers ?? body.paperSets],
      ['section', body.sections ?? body.sectionSets],
      ['topic', body.topics ?? body.topicSets],
    ] as const) {
      if (!Array.isArray(sets))
        throw new Error(`Invalid mock test ${kind} sets.`);
      for (const set of sets) {
        if (typeof set?.setSlug !== 'string') continue;
        const setSlug = set.setSlug.trim();
        const questionCount = set.questionCount ?? (kind === 'paper' ? 1 : 0);
        if (
          !/^[a-z0-9-]{1,120}$/.test(setSlug) ||
          !Number.isInteger(questionCount)
        )
          continue;
        if (
          evaluateMockTestSetEligibility({ kind, questionCount, setSlug })
            .inSitemap
        )
          mockTestSetPaths.push(`/mock-tests/${examKey}/${setSlug}`);
      }
    }
  }

  // Ask the API for each hub's count instead of guessing it from the job list.
  const hubSlugs: string[] = [];
  for (let start = 0; start < JOB_HUBS.length; start += SITEMAP_PAGE_BATCH) {
    const batch = JOB_HUBS.slice(start, start + SITEMAP_PAGE_BATCH);
    const totals = await Promise.all(
      batch.map(async (hub) => {
        const params = jobSearchParams(hubListFilters(hub));
        const { pagination } = await fetchCatalogue(
          // istDate only rolls the cached count over at midnight in India.
          `/api/jobs?${params}&pageSize=1&istDate=${sitemapIndiaDateKey(options.now)}`,
        );
        const total = (pagination as { totalItems?: unknown } | undefined)
          ?.totalItems;
        if (!Number.isInteger(total)) throw new Error('Invalid job count.');
        return total as number;
      }),
    );
    hubSlugs.push(
      ...batch.filter((_, i) => totals[i]! > 0).map((hub) => hub.slug),
    );
  }

  const [examUpdatePaths, corporatePaths, prepPaths] = await Promise.all([
    collectExamUpdatePaths(backendUrl, fetchImpl, modifiedByPath),
    collectCorporatePaths(backendUrl, fetchImpl, modifiedByPath),
    collectPrepPaths(backendUrl, fetchImpl),
  ]);

  return buildSitemapEntries(allJobs, {
    origin: options.origin,
    now: options.now,
    modifiedByPath,
    hubSlugs,
    paperHubs,
    paperPaths,
    examUpdatePaths,
    corporatePaths,
    prepPaths,
    mockTestExamKeys,
    mockTestSetPaths,
  });
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  return generateSitemap();
}
