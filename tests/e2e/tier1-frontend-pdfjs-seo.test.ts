import { emptyCatalogues } from './helpers/sitemap-fixtures.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { after, before, describe, it } from 'node:test';
import { expect } from 'playwright/test';
import type { Browser, Page } from 'playwright';
import {
  assertCanvasRendered,
  launchTestBrowser,
  startNextServer,
  type NextServerHandle,
} from './helpers/next-harness.js';
import { createSyntheticPdf } from './helpers/pdf-fixtures.js';
import {
  startRangeAndR2Server,
  type RangeR2ServerHandle,
} from './helpers/range-r2-server.js';

interface MockPaperSummary {
  id: string;
  examKey: string;
  slug: string;
  examName: string;
  title: string;
  year: number;
  stageOrPaper: string | null;
  language: string | null;
  questionCount: number | null;
  durationMinutes: number | null;
  maxMarks: number | null;
  hasQuestionPaper: boolean;
  hasAnswerKey: boolean;
  answerKeyStatus: 'NONE' | 'PROVISIONAL' | 'FINAL';
}

interface MockPaperDetail {
  id: string;
  examKey: string;
  slug: string;
  examName: string;
  title: string;
  year: number;
  stageOrPaper: string | null;
  language: string | null;
  questionCount: number | null;
  durationMinutes: number | null;
  maxMarks: number | null;
  questionPaperR2Url: string | null;
  questionPaperOfficialUrl: string | null;
  questionPaperSizeBytes: number | null;
  answerKeyR2Url: string | null;
  answerKeyOfficialUrl: string | null;
  answerKeySizeBytes: number | null;
  answerKeyStatus: 'NONE' | 'PROVISIONAL' | 'FINAL';
  previewQuestions: Array<{
    question: string;
    options?: string[];
    answer?: string;
    topic?: string;
  }>;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

interface MockJobDetail {
  id: string;
  slug: string;
  postName: string;
  organization: string;
  vacancies: number | null;
  applicationLastDate: string | null;
  officialPostedDate?: string | null;
  educationRequired: string | null;
  payLevel?: string | null;
  source: { name: string };
  minAge: number | null;
  maxAge: number | null;
  minEducationLevel: string | null;
  examKey: string | null;
  papers: MockPaperSummary[];
  reviewedDetails: Record<string, unknown>;
}

interface PdfJsCallRecord {
  url: unknown;
  disableStream: unknown;
  disableAutoFetch: unknown;
  isEvalSupported: unknown;
  workerSrc: string | null;
}

const BLOCKED_AGGREGATOR_HOSTS = [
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

function extractJsonLdBlocks(html: string): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const regex =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match = regex.exec(html);
  while (match !== null) {
    const raw = match[1]?.trim();
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object') {
            blocks.push(item as Record<string, unknown>);
          }
        }
      } else if (parsed && typeof parsed === 'object') {
        blocks.push(parsed as Record<string, unknown>);
      }
    }
    match = regex.exec(html);
  }
  return blocks;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function installPdfJsSpy(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: PdfJsCallRecord[] = [];
    (
      window as unknown as { __pdfjsGetDocumentCalls: PdfJsCallRecord[] }
    ).__pdfjsGetDocumentCalls = calls;
    let currentLib: unknown;
    Object.defineProperty(window, 'pdfjsLib', {
      configurable: true,
      enumerable: true,
      get() {
        return currentLib;
      },
      set(lib: {
        GlobalWorkerOptions?: { workerSrc?: string };
        getDocument?: (opts: Record<string, unknown>) => unknown;
      }) {
        if (
          lib &&
          typeof lib === 'object' &&
          typeof lib.getDocument === 'function'
        ) {
          currentLib = new Proxy(lib, {
            get(target, prop, receiver) {
              if (prop === 'getDocument') {
                return (opts: Record<string, unknown>) => {
                  calls.push({
                    url: opts?.url,
                    disableStream: opts?.disableStream,
                    disableAutoFetch: opts?.disableAutoFetch,
                    isEvalSupported: opts?.isEvalSupported,
                    workerSrc: target.GlobalWorkerOptions?.workerSrc ?? null,
                  });
                  return target.getDocument!(opts);
                };
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          return;
        }
        currentLib = lib;
      },
    });
  });
}

async function readPdfJsCalls(page: Page): Promise<PdfJsCallRecord[]> {
  return await page.evaluate(() => {
    const w = window as unknown as {
      __pdfjsGetDocumentCalls?: PdfJsCallRecord[];
    };
    return Array.isArray(w.__pdfjsGetDocumentCalls)
      ? w.__pdfjsGetDocumentCalls
      : [];
  });
}

interface MockFrontendBackend {
  url: string;
  server: Server;
  close: () => Promise<void>;
}

async function startMockFrontendBackend(
  rangeServer: RangeR2ServerHandle,
): Promise<MockFrontendBackend> {
  const qpKey = 'papers/upsc-nda/2026-nda-1-math-qp.pdf';
  const akKey = 'papers/upsc-nda/2026-nda-1-math-ak.pdf';
  const sscQpKey = 'papers/ssc-cgl/2025-cgl-tier1-qp.pdf';

  // >= 256 KB multi-page PDF ensures pdf.js triggers multi-chunk HTTP 206 Range reads.
  const ndaQpPdf = createSyntheticPdf({
    pageCount: 3,
    targetMinBytes: 256 * 1024,
    title: 'UPSC NDA I 2026 Mathematics',
    pagesText: [
      'UPSC NDA I 2026 Mathematics - Page 1',
      'UPSC NDA I 2026 Mathematics - Page 2',
      'UPSC NDA I 2026 Mathematics - Page 3',
    ],
  });
  const ndaAkPdf = createSyntheticPdf({
    pageCount: 2,
    targetMinBytes: 192 * 1024,
    title: 'UPSC NDA I 2026 Official Answer Key',
    pagesText: [
      'UPSC NDA I 2026 Answer Key - Set A',
      'UPSC NDA I 2026 Answer Key - Set B',
    ],
  });
  const sscQpPdf = createSyntheticPdf({
    pageCount: 2,
    targetMinBytes: 160 * 1024,
    title: 'SSC CGL 2025 Tier 1 Question Paper',
  });

  rangeServer.seedObject(qpKey, ndaQpPdf);
  rangeServer.seedObject(akKey, ndaAkPdf);
  rangeServer.seedObject(sscQpKey, sscQpPdf);

  const ndaPaperSlug = '2026-nda-1-mathematics-paper-answer-key';
  const ndaPaperDetail: MockPaperDetail = {
    id: 'paper-upsc-nda-2026-math',
    examKey: 'upsc-nda',
    slug: ndaPaperSlug,
    examName: 'UPSC NDA & NA',
    title: 'NDA & NA (I) 2026 Mathematics Question Paper',
    year: 2026,
    stageOrPaper: 'Paper-I Mathematics',
    language: 'English / Hindi',
    questionCount: 120,
    durationMinutes: 150,
    maxMarks: 300,
    questionPaperR2Url: `${rangeServer.url}/${qpKey}`,
    questionPaperOfficialUrl:
      'https://www.upsc.gov.in/sites/default/files/QP-NDA-I-2026-Math.pdf',
    questionPaperSizeBytes: ndaQpPdf.length,
    answerKeyR2Url: `${rangeServer.url}/${akKey}`,
    answerKeyOfficialUrl:
      'https://www.upsc.gov.in/sites/default/files/AK-NDA-I-2026-Math.pdf',
    answerKeySizeBytes: ndaAkPdf.length,
    answerKeyStatus: 'FINAL',
    previewQuestions: [
      {
        question:
          'Q1. What is the derivative of sin(x) with respect to x at x = 0?',
        options: ['0', '1', '-1', 'Undefined'],
        answer: '1',
        topic: 'Calculus',
      },
      {
        question:
          'Q2. If A is a 3x3 orthogonal matrix, what is the value of |det(A)|?',
        options: ['0', '1', '3', '9'],
        answer: '1',
        topic: 'Matrices',
      },
      {
        question:
          'Q3. Find the number of real roots of the equation x^2 + 4 = 0.',
        options: ['0', '1', '2', '4'],
        answer: '0',
        topic: 'Algebra',
      },
    ],
    isPublished: true,
    createdAt: '2026-11-10T00:00:00.000Z',
    updatedAt: '2026-11-12T00:00:00.000Z',
  };

  const sscPaperDetail: MockPaperDetail = {
    id: 'paper-ssc-cgl-2025-t1',
    examKey: 'ssc-cgl',
    slug: '2025-ssc-cgl-tier-1-shift-1',
    examName: 'SSC CGL',
    title: 'SSC CGL 2025 Tier-1 Shift-1 Official Paper',
    year: 2025,
    stageOrPaper: 'Tier-1',
    language: 'English / Hindi',
    questionCount: 100,
    durationMinutes: 60,
    maxMarks: 200,
    questionPaperR2Url: `${rangeServer.url}/${sscQpKey}`,
    questionPaperOfficialUrl:
      'https://ssc.gov.in/api/attachment/uploads/cgl-2025-tier1.pdf',
    questionPaperSizeBytes: sscQpPdf.length,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: null,
    answerKeySizeBytes: null,
    answerKeyStatus: 'PROVISIONAL',
    previewQuestions: [
      {
        question:
          'Q1. Which Article of the Constitution of India deals with Equality before Law?',
        topic: 'Polity',
      },
    ],
    isPublished: true,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-02T00:00:00.000Z',
  };

  const unpublishedPaperDetail: MockPaperDetail = {
    ...ndaPaperDetail,
    id: 'paper-upsc-nda-unpublished',
    slug: 'unpublished-paper-slug',
    title: 'Unpublished Draft NDA Paper',
    isPublished: false,
  };

  const ndaPaperSummary: MockPaperSummary = {
    id: ndaPaperDetail.id,
    examKey: ndaPaperDetail.examKey,
    slug: ndaPaperDetail.slug,
    examName: ndaPaperDetail.examName,
    title: ndaPaperDetail.title,
    year: ndaPaperDetail.year,
    stageOrPaper: ndaPaperDetail.stageOrPaper,
    language: ndaPaperDetail.language,
    questionCount: ndaPaperDetail.questionCount,
    durationMinutes: ndaPaperDetail.durationMinutes,
    maxMarks: ndaPaperDetail.maxMarks,
    hasQuestionPaper: true,
    hasAnswerKey: true,
    answerKeyStatus: 'FINAL',
  };

  const sscPaperSummary: MockPaperSummary = {
    id: sscPaperDetail.id,
    examKey: sscPaperDetail.examKey,
    slug: sscPaperDetail.slug,
    examName: sscPaperDetail.examName,
    title: sscPaperDetail.title,
    year: sscPaperDetail.year,
    stageOrPaper: sscPaperDetail.stageOrPaper,
    language: sscPaperDetail.language,
    questionCount: sscPaperDetail.questionCount,
    durationMinutes: sscPaperDetail.durationMinutes,
    maxMarks: sscPaperDetail.maxMarks,
    hasQuestionPaper: true,
    hasAnswerKey: false,
    answerKeyStatus: 'PROVISIONAL',
  };

  const ndaJob: MockJobDetail = {
    id: 'job-upsc-nda-2026',
    slug: 'upsc-nda-na-2026-job',
    postName: 'UPSC NDA & NA (I) 2026 Recruitment',
    organization: 'Union Public Service Commission',
    vacancies: 400,
    applicationLastDate: '2099-12-31T00:00:00.000Z',
    officialPostedDate: '2026-11-01T00:00:00.000Z',
    educationRequired: '12th pass',
    minEducationLevel: 'TWELFTH',
    payLevel: 'Level 10',
    minAge: 16,
    maxAge: 19,
    examKey: 'upsc-nda',
    papers: [ndaPaperSummary],
    source: { name: 'UPSC Official' },
    reviewedDetails: {
      post_name: 'UPSC NDA & NA (I) 2026 Recruitment',
      recruiting_body: 'Union Public Service Commission',
      vacancies: 400,
      application_last_date: '2099-12-31',
      official_posted_date: '2026-11-01',
      education_required: '12th pass',
      locations: ['All India'],
      official_site_url: 'https://www.upsc.gov.in',
      apply_url: 'https://upsconline.nic.in',
    },
  };

  const jkssbJob: MockJobDetail = {
    id: 'job-jkssb-driver-2026',
    slug: 'jkssb-driver-2026-job',
    postName: 'JKSSB Driver Recruitment 2026',
    organization: 'Jammu and Kashmir Services Selection Board',
    vacancies: 85,
    applicationLastDate: '2099-12-31T00:00:00.000Z',
    officialPostedDate: '2026-11-05T00:00:00.000Z',
    educationRequired: '10th pass',
    minEducationLevel: 'TENTH',
    payLevel: 'Level 2',
    minAge: 18,
    maxAge: 40,
    examKey: 'jkssb-driver',
    papers: [],
    source: { name: 'JKSSB Official' },
    reviewedDetails: {
      post_name: 'JKSSB Driver Recruitment 2026',
      recruiting_body: 'Jammu and Kashmir Services Selection Board',
      vacancies: 85,
      application_last_date: '2099-12-31',
      official_posted_date: '2026-11-05',
      education_required: '10th pass',
      locations: ['Jammu and Kashmir'],
      official_site_url: 'https://jkssb.nic.in',
      apply_url: 'https://jkssb.nic.in',
    },
  };

  const jobWithoutPapers: MockJobDetail = {
    id: 'job-without-papers',
    slug: 'job-without-papers',
    postName: 'ISRO Scientist Engineer 2026',
    organization: 'Indian Space Research Organisation',
    vacancies: 30,
    applicationLastDate: '2099-12-31T00:00:00.000Z',
    officialPostedDate: '2026-11-05T00:00:00.000Z',
    educationRequired: 'Graduate',
    minEducationLevel: 'BACHELOR',
    payLevel: 'Level 10',
    minAge: 21,
    maxAge: 28,
    examKey: null,
    papers: [],
    source: { name: 'ISRO Official' },
    reviewedDetails: {
      post_name: 'ISRO Scientist Engineer 2026',
      recruiting_body: 'Indian Space Research Organisation',
      vacancies: 30,
      application_last_date: '2099-12-31',
      official_posted_date: '2026-11-05',
      education_required: 'Graduate',
      locations: ['Bengaluru'],
      official_site_url: 'https://www.isro.gov.in',
      apply_url: 'https://www.isro.gov.in',
    },
  };

  const jobsList: MockJobDetail[] = [ndaJob, jkssbJob, jobWithoutPapers];

  const hubs = [
    {
      examKey: 'upsc-nda',
      examName: 'UPSC NDA & NA',
      paperCount: 1,
      latestYear: 2026,
    },
    {
      examKey: 'ssc-cgl',
      examName: 'SSC CGL',
      paperCount: 1,
      latestYear: 2025,
    },
  ];

  const hubDetails = new Map<string, Record<string, unknown>>([
    [
      'upsc-nda',
      {
        examKey: 'upsc-nda',
        examName: 'UPSC NDA & NA',
        papers: [ndaPaperSummary],
        jobs: [ndaJob],
      },
    ],
    [
      'ssc-cgl',
      {
        examKey: 'ssc-cgl',
        examName: 'SSC CGL',
        papers: [sscPaperSummary],
        jobs: [],
      },
    ],
    [
      'jkssb-driver',
      {
        examKey: 'jkssb-driver',
        examName: 'JKSSB Driver',
        papers: [],
        jobs: [jkssbJob],
      },
    ],
  ]);

  const paperDetails = new Map<string, MockPaperDetail>([
    [`upsc-nda/${ndaPaperSlug}`, ndaPaperDetail],
    [`ssc-cgl/${sscPaperDetail.slug}`, sscPaperDetail],
    [`upsc-nda/${unpublishedPaperDetail.slug}`, unpublishedPaperDetail],
  ]);

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname;

    if (pathname === '/api/auth/get-session') {
      sendJson(res, 401, { error: 'Please sign in again.' });
      return;
    }

    if (pathname === '/api/jobs/visitors/counts') {
      sendJson(res, 200, { counts: {} });
      return;
    }

    if (pathname === '/api/jobs') {
      const page = Math.max(
        1,
        Number(parsedUrl.searchParams.get('page') ?? '1'),
      );
      const pageSize = Math.max(
        1,
        Number(parsedUrl.searchParams.get('pageSize') ?? '10'),
      );
      const start = (page - 1) * pageSize;
      sendJson(res, 200, {
        data: jobsList.slice(start, start + pageSize),
        pagination: {
          page,
          pageSize,
          totalItems: jobsList.length,
          totalPages: Math.max(1, Math.ceil(jobsList.length / pageSize)),
        },
      });
      return;
    }

    if (pathname.startsWith('/api/jobs/')) {
      const idOrSlug = decodeURIComponent(pathname.slice('/api/jobs/'.length));
      const matched = jobsList.find(
        (j) => j.id === idOrSlug || j.slug === idOrSlug,
      );
      if (!matched) {
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }
      sendJson(res, 200, matched);
      return;
    }

    if (pathname !== '/api/papers' && emptyCatalogues.has(pathname))
      return sendJson(res, 200, emptyCatalogues.get(pathname));
    if (pathname === '/api/papers') {
      sendJson(res, 200, { hubs });
      return;
    }

    if (pathname.startsWith('/api/papers/')) {
      const parts = pathname
        .slice('/api/papers/'.length)
        .split('/')
        .map((segment) => decodeURIComponent(segment));
      if (parts.length === 1 && parts[0]) {
        const hub = hubDetails.get(parts[0]);
        if (!hub) {
          sendJson(res, 404, { error: 'Not Found' });
          return;
        }
        sendJson(res, 200, hub);
        return;
      }
      if (parts.length === 2 && parts[0] && parts[1]) {
        const detail = paperDetails.get(`${parts[0]}/${parts[1]}`);
        if (!detail || !detail.isPublished) {
          sendJson(res, 404, { error: 'Not Found' });
          return;
        }
        const relatedJobs = jobsList.filter((j) => j.examKey === parts[0]);
        sendJson(res, 200, { paper: detail, jobs: relatedJobs });
        return;
      }
    }

    sendJson(res, 404, { error: 'Not Found' });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');

  return {
    url: `http://127.0.0.1:${addr.port}`,
    server,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

describe('Tier 1 — Frontend SSR, pdf.js Range Viewer, Job Card & SEO (F21–F26)', () => {
  let rangeServer: RangeR2ServerHandle;
  let backend: MockFrontendBackend;
  let nextServer: NextServerHandle;
  let browser: Browser;
  let closeBrowser: (() => Promise<void>) | undefined;

  const paperPath = '/papers/upsc-nda/2026-nda-1-mathematics-paper-answer-key';

  before(async () => {
    rangeServer = await startRangeAndR2Server();
    backend = await startMockFrontendBackend(rangeServer);
    nextServer = await startNextServer({
      backendUrl: backend.url,
      siteUrl: 'https://hodivo.app',
    });
    const browserHandle = await launchTestBrowser();
    browser = browserHandle.browser;
    closeBrowser = browserHandle.close;
  });

  after(async () => {
    await Promise.allSettled([
      closeBrowser?.(),
      nextServer?.close(),
      backend?.close(),
      rangeServer?.close(),
    ]);
  });

  describe('T1-44..T1-65 Frontend & pdf.js assertions', () => {
    it('T1-44 (F21): SSR /papers renders populated exam hubs, canonical link, and BreadcrumbList JSON-LD', async () => {
      const response = await fetch(`${nextServer.url}/papers`);
      assert.equal(response.status, 200);
      const html = await response.text();

      assert.match(html, /<h1[^>]*>[\s\S]*?<\/h1>/i);
      assert.match(
        html,
        /<link[^>]*rel="canonical"[^>]*href="https:\/\/hodivo\.app\/papers"/i,
      );
      assert.match(html, /href="\/papers\/upsc-nda"/);
      assert.match(html, /href="\/papers\/ssc-cgl"/);
      assert.match(html, /UPSC NDA &amp; NA|UPSC NDA & NA/);

      const jsonLd = extractJsonLdBlocks(html);
      const breadcrumb = jsonLd.find(
        (item) => item['@type'] === 'BreadcrumbList',
      );
      assert.ok(breadcrumb, 'Expected BreadcrumbList JSON-LD on /papers');
      const items = breadcrumb.itemListElement as Array<
        Record<string, unknown>
      >;
      assert.ok(Array.isArray(items) && items.length >= 2);
      assert.equal(items[0]?.item, 'https://hodivo.app/');
      assert.equal(items[1]?.item, 'https://hodivo.app/papers');
    });

    it('T1-45 (F22): SSR /papers/[examKey] (populated) renders paper list, linked jobs, and indexable metadata', async () => {
      const response = await fetch(`${nextServer.url}/papers/upsc-nda`);
      assert.equal(response.status, 200);
      const html = await response.text();

      assert.doesNotMatch(
        html,
        /<meta[^>]*name="robots"[^>]*content="[^"]*noindex/i,
      );
      assert.match(
        html,
        /<link[^>]*rel="canonical"[^>]*href="https:\/\/hodivo\.app\/papers\/upsc-nda"/i,
      );
      assert.match(html, new RegExp(`href="${paperPath}"`));
      assert.match(
        html,
        /NDA &amp; NA \(I\) 2026 Mathematics|NDA & NA \(I\) 2026 Mathematics/,
      );
      assert.match(
        html,
        /UPSC NDA &amp; NA \(I\) 2026 Recruitment|UPSC NDA & NA \(I\) 2026 Recruitment/,
      );

      const jsonLd = extractJsonLdBlocks(html);
      const breadcrumb = jsonLd.find(
        (item) => item['@type'] === 'BreadcrumbList',
      );
      assert.ok(
        breadcrumb,
        'Expected BreadcrumbList JSON-LD on /papers/upsc-nda',
      );
      const items = breadcrumb.itemListElement as Array<
        Record<string, unknown>
      >;
      assert.ok(Array.isArray(items) && items.length >= 3);
      assert.equal(items[2]?.item, 'https://hodivo.app/papers/upsc-nda');
    });

    it('T1-46 (F22): SSR /papers/[examKey] (empty known hub) returns 200 OK with noindex, follow', async () => {
      const response = await fetch(`${nextServer.url}/papers/jkssb-driver`);
      assert.equal(response.status, 200);
      const html = await response.text();

      assert.match(
        html,
        /<meta[^>]*name="robots"[^>]*content="noindex,\s*follow"/i,
      );
      assert.match(html, /JKSSB Driver Recruitment 2026/);
      assert.match(html, /href="\/jobs\/jkssb-driver-2026-job"/);
      assert.match(
        html,
        /no (?:previous year )?papers|coming soon|not available yet/i,
      );
    });

    it('T1-47 (F23): SSR /papers/[examKey]/[paperSlug] renders unified Question Paper + Answer Key tabs and visible metadata', async (t) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      t.after(() => context.close());
      const page = await context.newPage();

      const res = await page.goto(`${nextServer.url}${paperPath}`);
      assert.equal(res?.status(), 200);

      const qpTab = page
        .locator('[role="tab"], button')
        .filter({ hasText: /question paper/i })
        .first();
      const akTab = page
        .locator('[role="tab"], button')
        .filter({ hasText: /answer key/i })
        .first();
      await expect(qpTab).toBeVisible();
      await expect(akTab).toBeVisible();

      const mainText = await page.locator('main').innerText();
      assert.match(mainText, /2026/);
      assert.match(mainText, /Paper-I Mathematics/);
      assert.match(mainText, /English \/ Hindi/);
      assert.match(mainText, /120/);
      assert.match(mainText, /150/);
      assert.match(mainText, /300/);
      assert.match(mainText, /Final/i);
    });

    it('T1-48 (F23): SSR /papers/[examKey]/[paperSlug] renders visible previewQuestions in initial HTML without hidden OCR dumps', async (t) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      t.after(() => context.close());
      const page = await context.newPage();

      const res = await page.goto(`${nextServer.url}${paperPath}`);
      assert.equal(res?.status(), 200);

      const expectedQuestions = [
        'What is the derivative of sin(x) with respect to x at x = 0?',
        'If A is a 3x3 orthogonal matrix, what is the value of |det(A)|?',
        'Find the number of real roots of the equation x^2 + 4 = 0.',
      ];

      for (const questionText of expectedQuestions) {
        const locator = page.getByText(questionText, { exact: false }).first();
        await expect(locator).toBeVisible();

        const visibilityCheck = await locator.evaluate((el) => {
          let current: HTMLElement | null = el as HTMLElement;
          while (current) {
            const style = window.getComputedStyle(current);
            if (
              style.display === 'none' ||
              style.visibility === 'hidden' ||
              Number(style.opacity) === 0 ||
              current.hasAttribute('hidden') ||
              current.classList.contains('sr-only')
            ) {
              return false;
            }
            current = current.parentElement;
          }
          return true;
        });
        assert.equal(
          visibilityCheck,
          true,
          `Preview question must be visibly rendered, not hidden: ${questionText}`,
        );
      }

      const hiddenOcrCount = await page
        .locator('main .sr-only, main [hidden], main [aria-hidden="true"]')
        .evaluateAll(
          (elements) =>
            elements.filter((el) => (el.textContent?.trim().length ?? 0) > 80)
              .length,
        );
      assert.equal(
        hiddenOcrCount,
        0,
        'Must not embed hidden OCR text dumps in HTML',
      );
    });

    it('T1-49 (F23): SSR /papers/[examKey]/[paperSlug] sets BreadcrumbList JSON-LD and canonical URL', async () => {
      const response = await fetch(`${nextServer.url}${paperPath}`);
      assert.equal(response.status, 200);
      const html = await response.text();

      const expectedCanonical = `https://hodivo.app${paperPath}`;
      assert.match(
        html,
        new RegExp(
          `<link[^>]*rel="canonical"[^>]*href="${expectedCanonical.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`,
          'i',
        ),
      );

      const jsonLd = extractJsonLdBlocks(html);
      const breadcrumb = jsonLd.find(
        (item) => item['@type'] === 'BreadcrumbList',
      );
      assert.ok(breadcrumb, 'Expected BreadcrumbList JSON-LD on paper detail');
      const items = breadcrumb.itemListElement as Array<
        Record<string, unknown>
      >;
      assert.equal(items.length, 4);
      assert.equal(items[0]?.item, 'https://hodivo.app/');
      assert.equal(items[1]?.item, 'https://hodivo.app/papers');
      assert.equal(items[2]?.item, 'https://hodivo.app/papers/upsc-nda');
      assert.equal(items[3]?.item, expectedCanonical);
    });

    it('T1-50 (F24): pdf.js canvas viewer initializes with { disableStream: true, disableAutoFetch: true, isEvalSupported: false }', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      const requestedAssets: string[] = [];
      page.on('request', (req) => {
        requestedAssets.push(req.url());
      });
      await installPdfJsSpy(page);

      await page.goto(`${nextServer.url}${paperPath}`);
      await assertCanvasRendered(page);

      assert.ok(
        requestedAssets.some((u) =>
          u.includes('/prepare-file/210e2c2ef75fe79d/pdfjs/pdf.min.js'),
        ),
        'Expected vendor pdf.min.js script to load',
      );

      const calls = await readPdfJsCalls(page);
      assert.ok(
        calls.length >= 1,
        'Expected pdfjsLib.getDocument to be called',
      );
      const firstCall = calls[0]!;
      assert.equal(
        firstCall.url,
        `${rangeServer.url}/papers/upsc-nda/2026-nda-1-math-qp.pdf`,
      );
      assert.equal(firstCall.disableStream, true);
      assert.equal(firstCall.disableAutoFetch, true);
      assert.equal(firstCall.isEvalSupported, false);
      assert.match(
        firstCall.workerSrc ?? '',
        /\/prepare-file\/210e2c2ef75fe79d\/pdfjs\/pdf\.worker\.min\.js$/,
      );
    });

    it('T1-51 (F24): pdf.js canvas viewer fetches Range chunks (206 Partial Content) and renders Page 1 on <canvas>', async (t) => {
      rangeServer.resetCalls();
      const page = await browser.newPage();
      t.after(() => page.close());

      await page.goto(`${nextServer.url}${paperPath}`);
      const stats = await assertCanvasRendered(page);
      assert.ok(stats.width > 0 && stats.height > 0);
      assert.ok(stats.nonBlankPixels > 0 || stats.distinctChannels > 1);

      await expect(page.locator('iframe')).toHaveCount(0);

      const rangeCalls = rangeServer
        .getRangeCalls()
        .filter((call) => call.key.endsWith('2026-nda-1-math-qp.pdf'));
      assert.ok(
        rangeCalls.length >= 1,
        'Expected HTTP Range requests to range-r2-server',
      );
      assert.ok(
        rangeCalls.some(
          (call) =>
            call.status === 206 &&
            call.rangeHeader !== null &&
            /^bytes=/.test(call.rangeHeader),
        ),
        'Expected at least one 206 Partial Content Range response',
      );
    });

    it('T1-52 (F24): pdf.js pagination controls navigate Page 1 -> Page 2 -> Page 1', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      await page.goto(`${nextServer.url}${paperPath}`);
      await assertCanvasRendered(page, 'canvas[data-rendered-page="1"]');
      const page1DataUrl = await page
        .locator('canvas')
        .first()
        .evaluate((el) => (el as HTMLCanvasElement).toDataURL('image/png'));

      await expect(page.getByText(/1\s*(?:\/|of)\s*3/i).first()).toBeVisible();

      const nextButton = page.getByRole('button', { name: /next/i }).first();
      const prevButton = page.getByRole('button', { name: /prev/i }).first();

      await nextButton.click();
      await expect(page.getByText(/2\s*(?:\/|of)\s*3/i).first()).toBeVisible();
      await assertCanvasRendered(page, 'canvas[data-rendered-page="2"]');

      const page2DataUrl = await page
        .locator('canvas')
        .first()
        .evaluate((el) => (el as HTMLCanvasElement).toDataURL('image/png'));
      assert.notEqual(
        page2DataUrl,
        page1DataUrl,
        'Expected canvas image to update when navigating to Page 2',
      );

      await prevButton.click();
      await expect(page.getByText(/1\s*(?:\/|of)\s*3/i).first()).toBeVisible();
      await assertCanvasRendered(page, 'canvas[data-rendered-page="1"]');
      const backToPage1DataUrl = await page
        .locator('canvas')
        .first()
        .evaluate((el) => (el as HTMLCanvasElement).toDataURL('image/png'));
      assert.equal(
        backToPage1DataUrl,
        page1DataUrl,
        'Expected Page 1 canvas output after returning from Page 2',
      );
    });

    it('T1-53 (F24): Switching Question Paper <-> Answer Key tabs loads respective R2 PDF onto <canvas>', async (t) => {
      rangeServer.resetCalls();
      const page = await browser.newPage();
      t.after(() => page.close());

      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      await installPdfJsSpy(page);

      await page.goto(`${nextServer.url}${paperPath}`);
      await assertCanvasRendered(
        page,
        'canvas[aria-label$="question paper page 1"][data-rendered-page="1"]',
      );
      const qpCanvasDataUrl = await page
        .locator('canvas')
        .first()
        .evaluate((el) => (el as HTMLCanvasElement).toDataURL('image/png'));

      const akTab = page
        .locator('[role="tab"], button')
        .filter({ hasText: /answer key/i })
        .first();
      await akTab.click();

      await expect
        .poll(async () => {
          const calls = await readPdfJsCalls(page);
          return calls.some(
            (call) =>
              call.url ===
              `${rangeServer.url}/papers/upsc-nda/2026-nda-1-math-ak.pdf`,
          );
        })
        .toBe(true);

      await assertCanvasRendered(
        page,
        'canvas[aria-label$="answer key page 1"][data-rendered-page="1"]',
      );
      const akCanvasDataUrl = await page
        .locator('canvas')
        .first()
        .evaluate((el) => (el as HTMLCanvasElement).toDataURL('image/png'));
      assert.notEqual(
        akCanvasDataUrl,
        qpCanvasDataUrl,
        'Expected Answer Key tab to render Answer Key PDF onto canvas',
      );

      const qpTab = page
        .locator('[role="tab"], button')
        .filter({ hasText: /question paper/i })
        .first();
      await qpTab.click();
      await assertCanvasRendered(
        page,
        'canvas[aria-label$="question paper page 1"][data-rendered-page="1"]',
      );
      assert.deepEqual(pageErrors, []);
    });

    it('T1-54 (F24): Mobile Chrome (390x844 & 320x700) and desktop (1280x800) viewports have zero horizontal overflow', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      const viewports = [
        { width: 390, height: 844 },
        { width: 320, height: 700 },
        { width: 1280, height: 800 },
      ];

      await page.goto(`${nextServer.url}${paperPath}`);
      await assertCanvasRendered(page);

      for (const vp of viewports) {
        await page.setViewportSize(vp);
        await assertCanvasRendered(page);

        const layout = await page.evaluate(() => {
          const canvas = document.querySelector('canvas');
          const canvasRect = canvas?.getBoundingClientRect();
          const interactiveButtons = Array.from(
            document.querySelectorAll('main button, main [role="tab"]'),
          )
            .filter((el) => {
              const style = window.getComputedStyle(el);
              return style.display !== 'none' && style.visibility !== 'hidden';
            })
            .map((el) => {
              const rect = el.getBoundingClientRect();
              return {
                label: el.textContent?.trim() ?? '',
                width: rect.width,
                height: rect.height,
              };
            });
          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            canvasRight: canvasRect?.right ?? 0,
            interactiveButtons,
          };
        });

        assert.ok(
          layout.scrollWidth <= layout.innerWidth,
          `Horizontal overflow at ${vp.width}x${vp.height}: scrollWidth=${layout.scrollWidth} > innerWidth=${layout.innerWidth}`,
        );
        assert.ok(
          layout.canvasRight <= vp.width + 1,
          `Canvas overflows viewport at ${vp.width}x${vp.height}: right=${layout.canvasRight}`,
        );
        assert.ok(layout.interactiveButtons.length >= 2);
        if (vp.width < 760) {
          for (const btn of layout.interactiveButtons) {
            assert.ok(
              btn.height >= 44 && btn.width >= 44,
              `Interactive viewer control "${btn.label}" below 44px tap target at ${vp.width}px: ${btn.width}x${btn.height}`,
            );
          }
        }
      }
    });

    it('T1-55 (F25): /jobs/[id] renders "Previous year papers" card (#previous-year-papers) when papers.length > 0', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      const res = await page.goto(
        `${nextServer.url}/jobs/upsc-nda-na-2026-job`,
      );
      assert.equal(res?.status(), 200);

      const section = page.locator('#previous-year-papers');
      await expect(section).toBeVisible();
      await expect(section).toContainText(/Previous year papers/i);
      await expect(section.locator(`a[href="${paperPath}"]`)).toBeVisible();
      await expect(section.locator('a[href="/papers/upsc-nda"]')).toBeVisible();
    });

    it('T1-56 (F25): /jobs/[id] ON THIS PAGE sidebar & mobile strip include jump link to #previous-year-papers when papers.length > 0', async (t) => {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
      });
      t.after(() => page.close());

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${nextServer.url}/jobs/upsc-nda-na-2026-job`);

      const desktopJump = page
        .locator(
          'nav[aria-label="Jump to job section"] a[href="#previous-year-papers"]',
        )
        .first();
      await expect(desktopJump).toBeVisible();
      await desktopJump.click();
      await expect(page).toHaveURL(/#previous-year-papers$/);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${nextServer.url}/jobs/upsc-nda-na-2026-job`);
      const mobileJump = page
        .locator(
          'nav[aria-label="Jump to job section"] a[href="#previous-year-papers"]',
        )
        .filter({ visible: true })
        .first();
      await expect(mobileJump).toBeVisible();
      await mobileJump.click();
      await expect(page).toHaveURL(/#previous-year-papers$/);
    });

    it('T1-57 (F25): /jobs/[id] omits BOTH "Previous year papers" card and ON THIS PAGE link when papers.length === 0', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      const res = await page.goto(`${nextServer.url}/jobs/job-without-papers`);
      assert.equal(res?.status(), 200);

      await expect(page.locator('#previous-year-papers')).toHaveCount(0);
      await expect(page.locator('a[href="#previous-year-papers"]')).toHaveCount(
        0,
      );
      const mainText = await page.locator('main').innerText();
      assert.doesNotMatch(mainText, /Previous year papers/i);
    });

    it('T1-58 (F26): app/sitemap.ts includes /papers, populated /papers/[examKey], and published /papers/[examKey]/[paperSlug]', async () => {
      const response = await fetch(`${nextServer.url}/sitemap.xml`);
      assert.equal(response.status, 200);
      const xml = await response.text();

      assert.match(xml, /<loc>https:\/\/hodivo\.app\/papers<\/loc>/);
      assert.match(xml, /<loc>https:\/\/hodivo\.app\/papers\/upsc-nda<\/loc>/);
      assert.match(xml, /<loc>https:\/\/hodivo\.app\/papers\/ssc-cgl<\/loc>/);
      assert.match(
        xml,
        new RegExp(`<loc>https://hodivo\\.app${paperPath}</loc>`),
      );
      assert.match(
        xml,
        /<loc>https:\/\/hodivo\.app\/papers\/ssc-cgl\/2025-ssc-cgl-tier-1-shift-1<\/loc>/,
      );
      assert.match(xml, /<loc>https:\/\/hodivo\.app\/<\/loc>/);
      assert.match(xml, /<loc>https:\/\/hodivo\.app\/jobs<\/loc>/);
    });

    it('T1-59 (F26): app/sitemap.ts excludes empty /papers/[examKey] hubs and unpublished papers', async () => {
      const response = await fetch(`${nextServer.url}/sitemap.xml`);
      assert.equal(response.status, 200);
      const xml = await response.text();

      assert.doesNotMatch(xml, /\/papers\/jkssb-driver/);
      assert.doesNotMatch(xml, /unpublished-paper-slug/);
    });

    it('T1-60 (F26): FOOTER_COLUMNS includes { href: "/papers", label: "Previous year papers" }', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      await page.goto(nextServer.url);
      const papersFooterLink = page.locator('footer a[href="/papers"]').first();
      await expect(papersFooterLink).toBeVisible();
      await expect(papersFooterLink).toHaveText('Previous year papers');

      await papersFooterLink.click();
      await expect(page).toHaveURL(`${nextServer.url}/papers`);
    });

    it('T1-61 (F26): Footer SEO/DOM invariants preserved (no h2/h3 in footer, How Hodivo works, Typing practice, .site-footer, no noindex links)', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      for (const route of ['/', '/papers']) {
        await page.goto(`${nextServer.url}${route}`);
        await expect(page.locator('footer.site-footer')).toHaveCount(1);
        await expect(page.locator('footer h2, footer h3')).toHaveCount(0);
        await expect(
          page
            .locator('footer')
            .getByRole('link', { name: 'How Hodivo works', exact: true }),
        ).toBeVisible();
        await expect(
          page
            .locator('footer')
            .getByRole('link', { name: 'Typing practice', exact: true }),
        ).toBeVisible();
        await expect(page.locator('footer a[href="/profile"]')).toHaveCount(0);
        await expect(page.locator('footer a[href="/saved"]')).toHaveCount(0);
        await expect(page.locator('footer a[href="/results"]')).toHaveCount(0);
        await expect(page.locator('footer a[href="/sign-in"]')).toHaveCount(0);
      }
    });

    it('T1-62 (F26): Mobile footer link sits strictly above fixed .primary-navigation', async (t) => {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      t.after(() => page.close());

      await page.goto(`${nextServer.url}/papers`);
      const navBox = await page.locator('.primary-navigation').boundingBox();
      assert.ok(navBox, 'Expected .primary-navigation bounding box');

      for (const href of ['/papers', '/how-it-works']) {
        const footerLink = page.locator(`footer a[href="${href}"]`).first();
        await footerLink.scrollIntoViewIfNeeded();
        const linkBox = await footerLink.boundingBox();
        assert.ok(linkBox, `Expected bounding box for footer link ${href}`);
        assert.ok(
          linkBox.y + linkBox.height <= navBox.y,
          `Footer link ${href} (${linkBox.y + linkBox.height}) overlaps .primary-navigation (${navBox.y})`,
        );
      }
    });

    it('T1-63 (F23): Official source download/view links rendered with rel="noopener noreferrer" and never aggregator URLs', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      await page.goto(`${nextServer.url}${paperPath}`);

      const qpOfficial = page
        .locator(
          'a[href="https://www.upsc.gov.in/sites/default/files/QP-NDA-I-2026-Math.pdf"]',
        )
        .first();
      const akOfficial = page
        .locator(
          'a[href="https://www.upsc.gov.in/sites/default/files/AK-NDA-I-2026-Math.pdf"]',
        )
        .first();

      await expect(qpOfficial).toHaveAttribute('rel', /noopener/);
      await expect(qpOfficial).toHaveAttribute('rel', /noreferrer/);
      await expect(akOfficial).toHaveAttribute('rel', /noopener/);
      await expect(akOfficial).toHaveAttribute('rel', /noreferrer/);

      const allHrefs = await page
        .locator('main a[href]')
        .evaluateAll((links) =>
          links.map((a) => (a as HTMLAnchorElement).href.toLowerCase()),
        );
      for (const href of allHrefs) {
        for (const host of BLOCKED_AGGREGATOR_HOSTS) {
          assert.equal(
            href.includes(host),
            false,
            `Unexpected aggregator link found in DOM: ${href}`,
          );
        }
      }
    });

    it('T1-64 (F21, F22): SSR /papers and /papers/[examKey] preserve <header>, .site-footer, and keyboard skip-to-content link', async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());

      for (const route of ['/papers', '/papers/upsc-nda']) {
        await page.goto(`${nextServer.url}${route}`);
        await expect(page.locator('header.app-header')).toHaveCount(1);
        await expect(page.locator('footer.site-footer')).toHaveCount(1);

        await page.keyboard.press('Tab');
        await expect(page.locator(':focus')).toHaveText('Skip to content');
        await page.keyboard.press('Enter');
        await expect(page.locator('#main')).toBeFocused();
      }
    });

    it('T1-65 (F24): pdf.js viewer renders cleanly in both light and dark themes (data-theme="dark")', async (t) => {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      t.after(() => page.close());

      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.goto(`${nextServer.url}${paperPath}`);
      await assertCanvasRendered(page);

      await page.getByRole('button', { name: 'Switch to dark mode' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

      await assertCanvasRendered(page);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      assert.equal(hasOverflow, false);
      assert.deepEqual(pageErrors, []);
    });
  });
});
