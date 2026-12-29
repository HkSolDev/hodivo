import { emptyCatalogues } from './helpers/sitemap-fixtures.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import {
  createServer,
  type IncomingMessage,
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

interface BoundaryPaperSummary {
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

interface BoundaryPaperDetail {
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
  }> | null;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

interface BoundaryJobDetail {
  id: string;
  slug: string;
  postName: string;
  organization: string;
  vacancies: number | null;
  applicationLastDate: string | null;
  officialPostedDate?: string | null;
  educationRequired: string | null;
  payLevel?: string | null;
  minAge: number | null;
  maxAge: number | null;
  minEducationLevel: string | null;
  examKey: string | null;
  papers?: BoundaryPaperSummary[];
  source: { name: string };
  reviewedDetails: Record<string, unknown>;
}

interface PdfJsCallRecord {
  url: unknown;
  disableStream: unknown;
  disableAutoFetch: unknown;
  isEvalSupported: unknown;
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
      set(lib: { getDocument?: (opts: Record<string, unknown>) => unknown }) {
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

interface MockBoundaryBackendOptions {
  rangeBaseUrl: string;
  rangeOnlyPdfUrl: string;
  broken500PdfUrl: string;
  emptyHubs?: boolean;
  papersStatus503?: boolean;
  designReviewJobs?: boolean;
}

interface MockBoundaryBackendHandle {
  url: string;
  close: () => Promise<void>;
}

async function startBoundaryMockBackend(
  opts: MockBoundaryBackendOptions,
): Promise<MockBoundaryBackendHandle> {
  const twoPagePdf = createSyntheticPdf({
    pageCount: 2,
    targetMinBytes: 128 * 1024,
    title: 'Two Page Boundary Paper',
  });
  const onePagePdf = createSyntheticPdf({
    pageCount: 1,
    targetMinBytes: 80 * 1024,
    title: 'One Page Boundary Paper',
  });

  const twoPageUrl = `${opts.rangeBaseUrl}/papers/boundary/two-page.pdf`;
  const onePageUrl = `${opts.rangeBaseUrl}/papers/boundary/one-page.pdf`;
  const missing404Url = `${opts.rangeBaseUrl}/papers/boundary/missing-404.pdf`;

  // Note: startRangeAndR2Server is seeded by caller for shared server;
  // for isolated backends we reuse those deterministic URLs.
  const basePaper: BoundaryPaperDetail = {
    id: 'paper-boundary-base',
    examKey: 'upsc-nda',
    slug: '2026-nda-1-mathematics-paper-answer-key',
    examName: 'UPSC NDA & NA',
    title: 'NDA & NA (I) 2026 Mathematics',
    year: 2026,
    stageOrPaper: 'Paper-I Mathematics',
    language: 'English / Hindi',
    questionCount: 120,
    durationMinutes: 150,
    maxMarks: 300,
    questionPaperR2Url: twoPageUrl,
    questionPaperOfficialUrl: 'https://www.upsc.gov.in/nda-math-2026.pdf',
    questionPaperSizeBytes: twoPagePdf.length,
    answerKeyR2Url: onePageUrl,
    answerKeyOfficialUrl: 'https://www.upsc.gov.in/nda-math-2026-ak.pdf',
    answerKeySizeBytes: onePagePdf.length,
    answerKeyStatus: 'FINAL',
    previewQuestions: [
      {
        question: 'Q1. What is the rank of the 3x3 identity matrix?',
        options: ['0', '1', '2', '3'],
        answer: '3',
        topic: 'Matrices',
      },
    ],
    isPublished: true,
    createdAt: '2026-11-10T00:00:00.000Z',
    updatedAt: '2026-11-10T00:00:00.000Z',
  };

  const papersByRoute = new Map<string, BoundaryPaperDetail>([
    ['upsc-nda/2026-nda-1-mathematics-paper-answer-key', basePaper],
    [
      'upsc-nda/unpublished-paper-slug',
      {
        ...basePaper,
        id: 'paper-unpublished',
        slug: 'unpublished-paper-slug',
        isPublished: false,
      },
    ],
    [
      'upsc-nda/null-r2-official-only',
      {
        ...basePaper,
        id: 'paper-null-r2',
        slug: 'null-r2-official-only',
        title: 'Official Link Only Paper',
        questionPaperR2Url: null,
        questionPaperSizeBytes: null,
        answerKeyR2Url: null,
        answerKeySizeBytes: null,
        answerKeyStatus: 'NONE',
      },
    ],
    [
      'upsc-nda/no-answer-key-yet',
      {
        ...basePaper,
        id: 'paper-ak-none',
        slug: 'no-answer-key-yet',
        title: 'Answer Key Pending Paper',
        answerKeyR2Url: null,
        answerKeyOfficialUrl: null,
        answerKeySizeBytes: null,
        answerKeyStatus: 'NONE',
      },
    ],
    [
      'upsc-nda/null-preview-questions',
      {
        ...basePaper,
        id: 'paper-null-preview',
        slug: 'null-preview-questions',
        title: 'Null Preview Questions Paper',
        previewQuestions: null,
      },
    ],
    [
      'upsc-nda/empty-preview-questions',
      {
        ...basePaper,
        id: 'paper-empty-preview',
        slug: 'empty-preview-questions',
        title: 'Empty Preview Questions Paper',
        previewQuestions: [],
      },
    ],
    [
      'upsc-nda/xss-escaped-paper',
      {
        ...basePaper,
        id: 'paper-xss',
        slug: 'xss-escaped-paper',
        title: 'NDA <script>window.__xssFired=true</script> Paper',
        questionPaperR2Url: null,
        questionPaperOfficialUrl: 'javascript:alert(1)',
        answerKeyR2Url: null,
        answerKeyOfficialUrl: 'javascript:alert(2)',
        previewQuestions: [
          {
            question:
              '<img src="x" onerror="window.__xssFired=true"> Evaluate 2 + 2.',
            answer: '<script>window.__xssFired=true</script>4',
          },
        ],
      },
    ],
    [
      'upsc-nda/broken-404-pdf',
      {
        ...basePaper,
        id: 'paper-404-pdf',
        slug: 'broken-404-pdf',
        title: 'Broken 404 PDF Paper',
        questionPaperR2Url: missing404Url,
      },
    ],
    [
      'upsc-nda/broken-500-pdf',
      {
        ...basePaper,
        id: 'paper-500-pdf',
        slug: 'broken-500-pdf',
        title: 'Broken 500 PDF Paper',
        questionPaperR2Url: opts.broken500PdfUrl,
      },
    ],
    [
      'upsc-nda/single-page-paper',
      {
        ...basePaper,
        id: 'paper-single-page',
        slug: 'single-page-paper',
        title: 'Single Page Boundary Paper',
        questionPaperR2Url: onePageUrl,
      },
    ],
    [
      'upsc-nda/long-title-mobile-320',
      {
        ...basePaper,
        id: 'paper-long-title',
        slug: 'long-title-mobile-320',
        title:
          'Combined Defence Services & National Defence Academy Special Supplementary Examination Paper-I General Mathematics 2026 Shift-II',
        stageOrPaper:
          'Combined General Ability & Quantitative Aptitude Stage-I',
      },
    ],
    [
      'upsc-nda/range-only-206-paper',
      {
        ...basePaper,
        id: 'paper-range-only',
        slug: 'range-only-206-paper',
        title: 'Range 206 Only Paper',
        questionPaperR2Url: opts.rangeOnlyPdfUrl,
      },
    ],
  ]);

  const basePaperSummary: BoundaryPaperSummary = {
    id: basePaper.id,
    examKey: basePaper.examKey,
    slug: basePaper.slug,
    examName: basePaper.examName,
    title: basePaper.title,
    year: basePaper.year,
    stageOrPaper: basePaper.stageOrPaper,
    language: basePaper.language,
    questionCount: basePaper.questionCount,
    durationMinutes: basePaper.durationMinutes,
    maxMarks: basePaper.maxMarks,
    hasQuestionPaper: true,
    hasAnswerKey: true,
    answerKeyStatus: 'FINAL',
  };

  const commonReviewedDetails = {
    recruiting_body: 'Union Public Service Commission',
    vacancies: 400,
    application_last_date: '2099-12-31',
    official_posted_date: '2026-11-01',
    education_required: '12th pass',
    locations: ['All India'],
    official_site_url: 'https://www.upsc.gov.in',
    apply_url: 'https://upsconline.nic.in',
  };

  const jobWithPapers: BoundaryJobDetail = {
    id: 'job-boundary-with-papers',
    slug: 'job-boundary-with-papers',
    postName: 'UPSC NDA Boundary Job With Papers',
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
    papers: [basePaperSummary],
    source: { name: 'UPSC Official' },
    reviewedDetails: commonReviewedDetails,
  };

  const jobEmptyPapers: BoundaryJobDetail = {
    ...jobWithPapers,
    id: 'job-boundary-empty-papers',
    slug: 'job-boundary-empty-papers',
    postName: 'Job With Empty Papers Array',
    examKey: null,
    papers: [],
  };

  const jobOmittedPapers: BoundaryJobDetail = {
    id: 'job-boundary-omitted-papers',
    slug: 'job-boundary-omitted-papers',
    postName: 'Job With Omitted Papers Field',
    organization: 'Union Public Service Commission',
    vacancies: 400,
    applicationLastDate: '2099-12-31T00:00:00.000Z',
    officialPostedDate: '2026-11-01T00:00:00.000Z',
    educationRequired: '12th pass',
    minEducationLevel: 'TWELFTH',
    payLevel: 'Level 10',
    minAge: 16,
    maxAge: 19,
    examKey: null,
    source: { name: 'UPSC Official' },
    reviewedDetails: commonReviewedDetails,
  };

  const jobsList: BoundaryJobDetail[] = [
    jobWithPapers,
    jobEmptyPapers,
    jobOmittedPapers,
  ];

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
      if (opts.designReviewJobs) {
        sendJson(res, 200, {
          designReview: true,
          data: [
            {
              ...jobWithPapers,
              id: 'design-review-preview-job',
              slug: 'design-review-preview-job',
              postName: 'Design Review Preview Job',
            },
          ],
          pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
        });
        return;
      }
      sendJson(res, 200, {
        data: jobsList,
        pagination: {
          page: 1,
          pageSize: 10,
          totalItems: jobsList.length,
          totalPages: 1,
        },
      });
      return;
    }

    if (pathname.startsWith('/api/jobs/')) {
      const idOrSlug = decodeURIComponent(pathname.slice('/api/jobs/'.length));
      const found = jobsList.find(
        (j) => j.id === idOrSlug || j.slug === idOrSlug,
      );
      if (!found) {
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }
      sendJson(res, 200, found);
      return;
    }

    if (pathname !== '/api/papers' && emptyCatalogues.has(pathname))
      return sendJson(res, 200, emptyCatalogues.get(pathname));
    if (pathname === '/api/papers') {
      if (opts.papersStatus503) {
        sendJson(res, 503, { error: 'Database unavailable' });
        return;
      }
      if (opts.emptyHubs) {
        sendJson(res, 200, { hubs: [] });
        return;
      }
      sendJson(res, 200, {
        hubs: [
          {
            examKey: 'upsc-nda',
            examName: 'UPSC NDA & NA',
            paperCount: 1,
            latestYear: 2026,
          },
        ],
      });
      return;
    }

    if (pathname.startsWith('/api/papers/')) {
      if (opts.papersStatus503) {
        sendJson(res, 503, { error: 'Database unavailable' });
        return;
      }
      const parts = pathname
        .slice('/api/papers/'.length)
        .split('/')
        .map((segment) => decodeURIComponent(segment));
      if (parts.length === 1 && parts[0]) {
        if (parts[0] === 'upsc-nda') {
          sendJson(res, 200, {
            examKey: 'upsc-nda',
            examName: 'UPSC NDA & NA',
            papers: [basePaperSummary],
            jobs: [jobWithPapers],
          });
          return;
        }
        sendJson(res, 404, { error: 'Not Found' });
        return;
      }
      if (parts.length === 2 && parts[0] && parts[1]) {
        const paper = papersByRoute.get(`${parts[0]}/${parts[1]}`);
        if (!paper || !paper.isPublished) {
          sendJson(res, 404, { error: 'Not Found' });
          return;
        }
        sendJson(res, 200, { paper, jobs: [jobWithPapers] });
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
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

interface RangeOnlyProbeServer {
  pdfUrl: string;
  broken500Url: string;
  getRange206Count: () => number;
  getNonRangeFullTransfers: () => number;
  resetCounts: () => void;
  close: () => Promise<void>;
}

async function startRangeOnlyAndErrorProbeServer(
  pdfBytes: Buffer,
): Promise<RangeOnlyProbeServer> {
  let range206Count = 0;
  let nonRangeFullTransfers = 0;

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD');
      res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
      res.setHeader(
        'Access-Control-Expose-Headers',
        'Content-Length, Content-Range, Accept-Ranges, ETag',
      );
      res.setHeader('Vary', 'Origin');
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/broken-500.pdf') {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Server Error');
      return;
    }

    if (pathname === '/range-only.pdf') {
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
        const [rawStart, rawEnd] = rangeHeader.slice(6).split('-');
        const start = Number(rawStart || '0');
        const end = rawEnd
          ? Math.min(Number(rawEnd), pdfBytes.length - 1)
          : pdfBytes.length - 1;
        if (
          !Number.isInteger(start) ||
          !Number.isInteger(end) ||
          start < 0 ||
          start > end ||
          start >= pdfBytes.length
        ) {
          res.writeHead(416, {
            'Content-Range': `bytes */${pdfBytes.length}`,
          });
          res.end();
          return;
        }
        const chunk = pdfBytes.subarray(start, end + 1);
        range206Count += 1;
        res.writeHead(206, {
          'Content-Type': 'application/pdf',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${pdfBytes.length}`,
          'Content-Length': String(chunk.length),
        });
        res.end(req.method === 'HEAD' ? undefined : chunk);
        return;
      }

      // Advertise Accept-Ranges & Content-Length on initial probe without completing full body transfer.
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(pdfBytes.length),
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      // Write only header bytes slowly so pdf.js with disableStream:true aborts and switches to 206 Range chunks.
      const timer = setTimeout(() => {
        if (!res.destroyed) {
          nonRangeFullTransfers += 1;
          res.end(pdfBytes);
        }
      }, 2_000);
      res.on('close', () => clearTimeout(timer));
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    pdfUrl: `${baseUrl}/range-only.pdf`,
    broken500Url: `${baseUrl}/broken-500.pdf`,
    getRange206Count: () => range206Count,
    getNonRangeFullTransfers: () => nonRangeFullTransfers,
    resetCounts: () => {
      range206Count = 0;
      nonRangeFullTransfers = 0;
    },
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

describe('Tier 2 — Frontend, pdf.js & SEO Boundaries (T2-46..T2-65)', () => {
  let rangeServer: RangeR2ServerHandle;
  let probeServer: RangeOnlyProbeServer;
  let backend: MockBoundaryBackendHandle;
  let nextServer: NextServerHandle;
  let browser: Browser;
  let closeBrowser: (() => Promise<void>) | undefined;

  before(async () => {
    rangeServer = await startRangeAndR2Server();
    rangeServer.seedObject(
      'papers/boundary/two-page.pdf',
      createSyntheticPdf({
        pageCount: 2,
        targetMinBytes: 128 * 1024,
        title: 'Two Page Boundary Paper',
      }),
    );
    rangeServer.seedObject(
      'papers/boundary/one-page.pdf',
      createSyntheticPdf({
        pageCount: 1,
        targetMinBytes: 80 * 1024,
        title: 'One Page Boundary Paper',
      }),
    );

    const rangeOnlyPdf = createSyntheticPdf({
      pageCount: 3,
      targetMinBytes: 256 * 1024,
      title: 'Range 206 Only Streaming Paper',
    });
    probeServer = await startRangeOnlyAndErrorProbeServer(rangeOnlyPdf);

    backend = await startBoundaryMockBackend({
      rangeBaseUrl: rangeServer.url,
      rangeOnlyPdfUrl: probeServer.pdfUrl,
      broken500PdfUrl: probeServer.broken500Url,
    });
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
      probeServer?.close(),
      rangeServer?.close(),
    ]);
  });

  it('T2-46 (F22): SSR /papers/unknown-exam-xyz returns HTTP 404 + noindex', async () => {
    const response = await fetch(`${nextServer.url}/papers/unknown-exam-xyz`);
    assert.equal(response.status, 404);
    const html = await response.text();
    assert.match(html, /<meta[^>]*name="robots"[^>]*content="noindex/i);
  });

  it('T2-47 (F22): SSR /papers/bad%20key and >128-char examKey return HTTP 404 (never 500)', async () => {
    const badKeyRes = await fetch(`${nextServer.url}/papers/bad%20key`);
    assert.equal(badKeyRes.status, 404);

    const longKeyRes = await fetch(
      `${nextServer.url}/papers/${'a'.repeat(129)}`,
    );
    assert.equal(longKeyRes.status, 404);
  });

  it('T2-48 (F23): SSR /papers/upsc-nda/missing-paper-slug returns HTTP 404', async () => {
    const response = await fetch(
      `${nextServer.url}/papers/upsc-nda/missing-paper-slug`,
    );
    assert.equal(response.status, 404);
  });

  it('T2-49 (F23): SSR /papers/upsc-nda/unpublished-paper-slug (isPublished: false) returns HTTP 404', async () => {
    const response = await fetch(
      `${nextServer.url}/papers/upsc-nda/unpublished-paper-slug`,
    );
    assert.equal(response.status, 404);
  });

  it('T2-50 (F23): Paper with questionPaperR2Url: null & questionPaperOfficialUrl present renders official link without mounting pdf.js on null', async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await installPdfJsSpy(page);

    const res = await page.goto(
      `${nextServer.url}/papers/upsc-nda/null-r2-official-only`,
    );
    assert.equal(res?.status(), 200);

    await expect(
      page
        .locator('a[href="https://www.upsc.gov.in/nda-math-2026.pdf"]')
        .first(),
    ).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);

    const calls = await readPdfJsCalls(page);
    assert.equal(
      calls.some((c) => !c.url),
      false,
      'pdf.js must never be called with null/empty URL',
    );
    assert.deepEqual(pageErrors, []);
  });

  it('T2-51 (F23): Paper with answerKeyStatus: NONE and answerKeyR2Url: null hides the unavailable Answer Key tab', async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${nextServer.url}/papers/upsc-nda/no-answer-key-yet`);
    await assertCanvasRendered(page);

    await expect(page.getByRole('tab', { name: /answer key/i })).toHaveCount(0);
    assert.deepEqual(pageErrors, []);
  });

  it('T2-52 (F23): Paper with previewQuestions: null or [] renders exam facts cleanly without empty broken lists', async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    for (const slug of ['null-preview-questions', 'empty-preview-questions']) {
      const res = await page.goto(`${nextServer.url}/papers/upsc-nda/${slug}`);
      assert.equal(res?.status(), 200);
      const mainText = await page.locator('main').innerText();
      assert.match(mainText, /2026/);
      assert.match(mainText, /Paper-I Mathematics/);
      assert.doesNotMatch(mainText, /\bnull\b|\bundefined\b/);
    }
    assert.deepEqual(pageErrors, []);
  });

  it('T2-53 (F23): Malicious javascript: URLs and <script>/<img> payloads in paper fields are safely escaped', async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());

    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });

    const res = await page.goto(
      `${nextServer.url}/papers/upsc-nda/xss-escaped-paper`,
    );
    assert.equal(res?.status(), 200);

    const xssFired = await page.evaluate(
      () => (window as unknown as { __xssFired?: unknown }).__xssFired,
    );
    assert.equal(xssFired, undefined);
    assert.deepEqual(dialogs, []);
    await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
    await expect(
      page.getByText('Evaluate 2 + 2.', { exact: false }).first(),
    ).toBeVisible();
  });

  it('T2-54 (F24): R2 PDF URL returning 404 or 500 displays accessible [role="alert"] error fallback', async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());

    for (const slug of ['broken-404-pdf', 'broken-500-pdf']) {
      await page.goto(`${nextServer.url}/papers/upsc-nda/${slug}`);
      const alert = page.locator('main [role="alert"]').first();
      await expect(alert).toBeVisible({ timeout: 15_000 });
      const alertText = await alert.innerText();
      assert.ok(
        alertText.trim().length > 0,
        `Expected descriptive alert text when PDF load fails for ${slug}`,
      );
    }
  });

  it('T2-55 (F24): Page navigation boundary disables Previous on Page 1 and Next on last page (N/N)', async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());

    await page.goto(
      `${nextServer.url}/papers/upsc-nda/2026-nda-1-mathematics-paper-answer-key`,
    );
    await assertCanvasRendered(page);

    const prevBtn = page.getByRole('button', { name: /prev/i }).first();
    const nextBtn = page.getByRole('button', { name: /next/i }).first();
    await expect(prevBtn).toBeDisabled();
    await expect(nextBtn).toBeEnabled();

    await nextBtn.click();
    await expect(page.getByText(/2\s*(?:\/|of)\s*2/i).first()).toBeVisible();
    await expect(nextBtn).toBeDisabled();
    await expect(prevBtn).toBeEnabled();

    await page.goto(`${nextServer.url}/papers/upsc-nda/single-page-paper`);
    await assertCanvasRendered(page);
    await expect(
      page.getByRole('button', { name: /prev/i }).first(),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: /next/i }).first(),
    ).toBeDisabled();
  });

  it('T2-56 (F24): Narrow mobile 320x700 viewport with long paper title & metadata has zero horizontal overflow', async (t) => {
    const page = await browser.newPage({
      viewport: { width: 320, height: 700 },
    });
    t.after(() => page.close());

    await page.goto(`${nextServer.url}/papers/upsc-nda/long-title-mobile-320`);
    await assertCanvasRendered(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    assert.equal(overflow, false);
  });

  it('T2-57 (F24): pdf.js completes render strictly via 206 Range chunks without downloading full non-Range stream', async (t) => {
    probeServer.resetCounts();
    const page = await browser.newPage();
    t.after(() => page.close());

    await page.goto(`${nextServer.url}/papers/upsc-nda/range-only-206-paper`);
    await assertCanvasRendered(page);

    assert.ok(
      probeServer.getRange206Count() >= 1,
      'Expected at least one 206 Partial Content Range chunk request',
    );
    assert.equal(
      probeServer.getNonRangeFullTransfers(),
      0,
      'Expected pdf.js with disableStream:true to abort full non-Range stream in favor of 206 chunks',
    );
  });

  it('T2-58 (F25): /jobs/[id] when job.papers is omitted (undefined) vs [] omits both card and ON THIS PAGE entry', async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());

    for (const id of [
      'job-boundary-omitted-papers',
      'job-boundary-empty-papers',
    ]) {
      const res = await page.goto(`${nextServer.url}/jobs/${id}`);
      assert.equal(res?.status(), 200);
      await expect(page.locator('#previous-year-papers')).toHaveCount(0);
      await expect(page.locator('a[href="#previous-year-papers"]')).toHaveCount(
        0,
      );
    }
  });

  it('T2-59 (F25): /jobs/[id] ON THIS PAGE link auto-opens collapsed #previous-year-papers <details>', async (t) => {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    t.after(() => page.close());

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${nextServer.url}/jobs/job-boundary-with-papers`);

    const details = page.locator('details#previous-year-papers');
    await expect(details).toHaveAttribute('open', '');

    await details.locator('> summary').click();
    await expect(details).not.toHaveAttribute('open', '');

    await page
      .locator(
        'nav[aria-label="Jump to job section"] a[href="#previous-year-papers"]',
      )
      .first()
      .click();
    await expect(details).toHaveAttribute('open', '');
    await expect(page).toHaveURL(/#previous-year-papers$/);
  });

  it('T2-60 (F26): /sitemap.xml fails safely on /api/papers 503 and excludes preview entries on designReview', async (t) => {
    const failingBackend = await startBoundaryMockBackend({
      rangeBaseUrl: rangeServer.url,
      rangeOnlyPdfUrl: probeServer.pdfUrl,
      broken500PdfUrl: probeServer.broken500Url,
      papersStatus503: true,
    });
    t.after(() => failingBackend.close());

    const failingNext = await startNextServer({
      backendUrl: failingBackend.url,
      siteUrl: 'https://hodivo.app',
    });
    t.after(() => failingNext.close());

    const res503 = await fetch(`${failingNext.url}/sitemap.xml`);
    assert.ok(
      res503.status >= 500,
      `Expected /sitemap.xml to fail loudly (>= 500) when /api/papers returns 503, got ${res503.status}`,
    );

    const previewBackend = await startBoundaryMockBackend({
      rangeBaseUrl: rangeServer.url,
      rangeOnlyPdfUrl: probeServer.pdfUrl,
      broken500PdfUrl: probeServer.broken500Url,
      designReviewJobs: true,
    });
    t.after(() => previewBackend.close());

    const previewNext = await startNextServer({
      backendUrl: previewBackend.url,
      siteUrl: 'https://hodivo.app',
    });
    t.after(() => previewNext.close());

    const resPreview = await fetch(`${previewNext.url}/sitemap.xml`);
    assert.equal(resPreview.status, 200);
    const previewXml = await resPreview.text();
    assert.doesNotMatch(previewXml, /design-review-preview-job/);
  });

  it('T2-61 (F26): SITE_URL=https://staging.hodivo.app or http://localhost:8080 always canonicalizes /papers* and sitemap to https://hodivo.app', async (t) => {
    for (const badSiteUrl of [
      'https://staging.hodivo.app',
      'http://localhost:8080',
    ]) {
      const stagedNext = await startNextServer({
        backendUrl: backend.url,
        siteUrl: badSiteUrl,
      });
      t.after(() => stagedNext.close());

      for (const route of [
        '/papers',
        '/papers/upsc-nda',
        '/papers/upsc-nda/2026-nda-1-mathematics-paper-answer-key',
      ]) {
        const res = await fetch(`${stagedNext.url}${route}`);
        assert.equal(res.status, 200);
        const html = await res.text();
        assert.match(
          html,
          new RegExp(
            `<link[^>]*rel="canonical"[^>]*href="https://hodivo\\.app${route}"`,
            'i',
          ),
        );
        assert.doesNotMatch(html, /staging\.hodivo\.app|localhost:8080/);
      }

      const sitemapRes = await fetch(`${stagedNext.url}/sitemap.xml`);
      assert.equal(sitemapRes.status, 200);
      const xml = await sitemapRes.text();
      assert.match(xml, /<loc>https:\/\/hodivo\.app\/papers<\/loc>/);
      assert.doesNotMatch(xml, /staging\.hodivo\.app|localhost:8080/);
    }
  });

  it('T2-62 (F21): SSR /papers when 0 hubs exist ({ hubs: [] }) renders 200 OK clean empty state', async (t) => {
    const emptyBackend = await startBoundaryMockBackend({
      rangeBaseUrl: rangeServer.url,
      rangeOnlyPdfUrl: probeServer.pdfUrl,
      broken500PdfUrl: probeServer.broken500Url,
      emptyHubs: true,
    });
    t.after(() => emptyBackend.close());

    const emptyNext = await startNextServer({
      backendUrl: emptyBackend.url,
      siteUrl: 'https://hodivo.app',
    });
    t.after(() => emptyNext.close());

    const res = await fetch(`${emptyNext.url}/papers`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(
      html,
      /<link[^>]*rel="canonical"[^>]*href="https:\/\/hodivo\.app\/papers"/i,
    );
    assert.match(html, /<h1[^>]*>[\s\S]*?<\/h1>/i);
  });

  it('T2-63 (F21, F22): SSR /papers and /papers/[examKey] propagate error (>= 500) when backend returns 503', async (t) => {
    const downBackend = await startBoundaryMockBackend({
      rangeBaseUrl: rangeServer.url,
      rangeOnlyPdfUrl: probeServer.pdfUrl,
      broken500PdfUrl: probeServer.broken500Url,
      papersStatus503: true,
    });
    t.after(() => downBackend.close());

    const downNext = await startNextServer({
      backendUrl: downBackend.url,
      siteUrl: 'https://hodivo.app',
    });
    t.after(() => downNext.close());

    const indexRes = await fetch(`${downNext.url}/papers`);
    assert.ok(
      indexRes.status >= 500,
      `Expected /papers to fail (>= 500) on backend 503, got ${indexRes.status}`,
    );

    const hubRes = await fetch(`${downNext.url}/papers/upsc-nda`);
    assert.ok(
      hubRes.status >= 500,
      `Expected /papers/upsc-nda to fail (>= 500) on backend 503, got ${hubRes.status}`,
    );
  });

  it('T2-64 (F23): No-JS browser (javaScriptEnabled: false) on /papers/[examKey]/[paperSlug] accesses facts, previewQuestions, and official links', async (t) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    t.after(() => context.close());
    const page = await context.newPage();

    const res = await page.goto(
      `${nextServer.url}/papers/upsc-nda/2026-nda-1-mathematics-paper-answer-key`,
    );
    assert.equal(res?.status(), 200);

    const main = page.locator('main');
    await expect(main).toContainText('2026');
    await expect(main).toContainText('Paper-I Mathematics');
    await expect(main).toContainText('120');
    await expect(main).toContainText('300');
    await expect(
      page
        .getByText('What is the rank of the 3x3 identity matrix?', {
          exact: false,
        })
        .first(),
    ).toBeVisible();
    await expect(
      page
        .locator('a[href="https://www.upsc.gov.in/nda-math-2026.pdf"]')
        .first(),
    ).toBeVisible();
    await expect(
      page
        .locator('a[href="https://www.upsc.gov.in/nda-math-2026-ak.pdf"]')
        .first(),
    ).toBeVisible();
  });

  it('T2-65 (F26): robots.txt allows /papers* (Allow: /) while disallowing /api/ and /admin/', async () => {
    const res = await fetch(`${nextServer.url}/robots.txt`);
    assert.equal(res.status, 200);
    const text = await res.text();

    assert.match(text, /^Allow:\s*\/$/m);
    assert.match(text, /^Disallow:\s*\/api\/$/m);
    assert.match(text, /^Disallow:\s*\/admin\/$/m);
    assert.match(text, /^Disallow:\s*\/profile$/m);
    assert.match(text, /^Disallow:\s*\/saved$/m);
    assert.match(text, /^Sitemap:\s*https:\/\/hodivo\.app\/sitemap\.xml$/m);
  });
});
