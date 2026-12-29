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
import { JOB_HUBS, hubPath, jobMatchesHub } from '../components/jobs/job-hubs';
import type {
  PaperHubResponse,
  PaperHubSummaryItem,
} from '../components/papers/papers-data';
import {
  fetchExamUpdates,
  isValidExamUpdateSlug,
} from '../components/exam-updates/exam-updates-data';
import { openPaperSlug } from '../components/papers/paper-hub-order';

const SITEMAP_PAGE_SIZE = 100;
const SITEMAP_MAX_PAGES = 100;
const SITEMAP_PAGE_BATCH = 3;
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
    }
  }

  const hubUrls: string[] = [];
  if (eligibleJobs.length > 0) {
    for (const hub of JOB_HUBS) {
      if (!eligibleJobs.some((job) => jobMatchesHub(job, hub))) continue;
      const url = new URL(hubPath(hub.slug), baseOrigin).href;
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        hubUrls.push(url);
      }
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
    if (!examKey || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(examKey)) continue;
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

  return [
    ...staticEntries,
    ...hubUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...mockTestUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...paperUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...examUpdateUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...corporateUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...prepUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
    ...jobUrls.map((url): MetadataRoute.Sitemap[number] => ({ url })),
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
): Promise<string[]> {
  const paths: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < SITEMAP_MAX_PAGES; page += 1) {
    const result = await fetchExamUpdates(
      { limit: SITEMAP_PAGE_SIZE, cursor, includeArchived: true },
      fetchImpl,
      backendUrl,
    );
    if (!result) break;
    for (const update of result.items) {
      if (isValidExamUpdateSlug(update.slug))
        paths.push(`/exam-updates/${update.slug}`);
    }
    if (!result.nextCursor || result.nextCursor === cursor) break;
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

  let paperHubs: PaperHubSummaryItem[] = [];
  const paperPaths: string[] = [];
  try {
    const hubsRes = await fetchImpl(`${backendUrl}/api/papers`, {
      next: { revalidate: 3600 },
    });
    if (hubsRes.ok) {
      const hubsBody = (await hubsRes.json()) as {
        hubs?: PaperHubSummaryItem[];
      };
      paperHubs = Array.isArray(hubsBody.hubs)
        ? hubsBody.hubs.filter((h) => h.paperCount > 0)
        : [];
      for (const hub of paperHubs) {
        const hubRes = await fetchImpl(
          `${backendUrl}/api/papers/${encodeURIComponent(hub.examKey)}`,
          { next: { revalidate: 3600 } },
        );
        if (!hubRes.ok) continue;
        const hubBody = (await hubRes.json()) as PaperHubResponse;
        const slug = openPaperSlug(hubBody.papers ?? []);
        if (slug) paperPaths.push(`/papers/${hub.examKey}/${slug}`);
      }
    }
  } catch {
    // Papers API may not be deployed yet; keep jobs sitemap healthy.
  }

  const mockTestExamKeys: string[] = [];
  const mockTestSetPaths: string[] = [];
  try {
    const mockRes = await fetchImpl(`${backendUrl}/api/mock-tests`, {
      next: { revalidate: 3600 },
    });
    if (mockRes.ok) {
      const mockBody = (await mockRes.json()) as {
        exams?: Array<{ examKey?: string; questionCount?: number }>;
      };
      for (const exam of mockBody.exams ?? []) {
        if (
          typeof exam.examKey === 'string' &&
          exam.examKey.trim() &&
          (typeof exam.questionCount !== 'number' || exam.questionCount > 0)
        ) {
          const examKey = exam.examKey.trim();
          mockTestExamKeys.push(examKey);
          try {
            const examRes = await fetchImpl(
              `${backendUrl}/api/mock-tests/${encodeURIComponent(examKey)}`,
              { next: { revalidate: 3600 } },
            );
            if (!examRes.ok) continue;
            const examBody = (await examRes.json()) as {
              sourcePapers?: Array<{
                setSlug?: string;
                questionCount?: number;
              }>;
              sections?: Array<{ setSlug?: string; questionCount?: number }>;
              topics?: Array<{ setSlug?: string; questionCount?: number }>;
              paperSets?: Array<{ setSlug?: string; questionCount?: number }>;
              sectionSets?: Array<{ setSlug?: string; questionCount?: number }>;
              topicSets?: Array<{ setSlug?: string; questionCount?: number }>;
            };
            const paperItems =
              examBody.sourcePapers ?? examBody.paperSets ?? [];
            const sectionItems =
              examBody.sections ?? examBody.sectionSets ?? [];
            const topicItems = examBody.topics ?? examBody.topicSets ?? [];
            for (const set of paperItems) {
              if (
                typeof set.setSlug === 'string' &&
                set.setSlug.trim() &&
                evaluateMockTestSetEligibility({
                  kind: 'paper',
                  questionCount: set.questionCount ?? 1,
                  setSlug: set.setSlug.trim(),
                }).inSitemap
              ) {
                mockTestSetPaths.push(
                  `/mock-tests/${examKey}/${set.setSlug.trim()}`,
                );
              }
            }
            for (const set of sectionItems) {
              if (
                typeof set.setSlug === 'string' &&
                set.setSlug.trim() &&
                evaluateMockTestSetEligibility({
                  kind: 'section',
                  questionCount: set.questionCount ?? 0,
                  setSlug: set.setSlug.trim(),
                }).inSitemap
              ) {
                mockTestSetPaths.push(
                  `/mock-tests/${examKey}/${set.setSlug.trim()}`,
                );
              }
            }
            for (const set of topicItems) {
              if (
                typeof set.setSlug === 'string' &&
                set.setSlug.trim() &&
                evaluateMockTestSetEligibility({
                  kind: 'topic',
                  questionCount: set.questionCount ?? 0,
                  setSlug: set.setSlug.trim(),
                }).inSitemap
              ) {
                mockTestSetPaths.push(
                  `/mock-tests/${examKey}/${set.setSlug.trim()}`,
                );
              }
            }
          } catch {
            // Keep exam hub in sitemap even if detail fetch fails.
          }
        }
      }
    }
  } catch {
    // Mock tests API may be temporarily unavailable; keep sitemap healthy.
  }

  const [examUpdatePaths, corporatePaths, prepPaths] = await Promise.all([
    collectExamUpdatePaths(backendUrl, fetchImpl),
    collectCorporatePaths(backendUrl, fetchImpl),
    collectPrepPaths(backendUrl, fetchImpl),
  ]);

  return buildSitemapEntries(allJobs, {
    origin: options.origin,
    now: options.now,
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
