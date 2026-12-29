import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React from 'react';
import { tsImport } from 'tsx/esm/api';
import { renderToStaticMarkup } from 'react-dom/server';
import { PaperReaderTabs } from '../components/papers/paper-reader-tabs.js';
import { PdfCanvasViewer } from '../components/papers/pdf-canvas-viewer.js';
import {
  fetchPaperHub,
  paperHubMetadata,
  paperDetailMetadata,
  papersIndexMetadata,
  normalizePreviewQuestions,
  paperPdfProxyUrl,
  paperReaderPdfUrl,
  PDF_VIEWER_LOAD_OPTIONS,
} from '../components/papers/papers-data.js';
import { buildSitemapEntries } from '../app/sitemap.js';
import { GET as getKeralaAnswerKey } from '../app/api/papers/kerala-assistant-2024-answer-key/route.js';
import { GET as getOfficialPaperPdf } from '../app/api/papers/official-pdf/route.js';

test('Paper and mock-test loading placeholders do not add page headings', async () => {
  const options = {
    parentURL: import.meta.url,
    tsconfig: 'tsconfig.next.json',
  };
  const [{ default: PapersLoading }, { default: MockTestsLoading }] =
    await Promise.all([
      tsImport('../app/papers/loading.tsx', options),
      tsImport('../app/mock-tests/loading.tsx', options),
    ]);
  for (const Loading of [PapersLoading, MockTestsLoading]) {
    const html = renderToStaticMarkup(React.createElement(Loading));
    assert.match(html, /role="status"/);
    assert.doesNotMatch(html, /<h1(?:\s|>)/i);
  }
});

test('PDF_VIEWER_LOAD_OPTIONS enforces Range streaming via disableStream and disableAutoFetch', () => {
  assert.deepEqual(PDF_VIEWER_LOAD_OPTIONS, {
    disableStream: true,
    disableAutoFetch: true,
  });
});

test('papersIndexMetadata sets canonical /papers and indexable metadata', () => {
  const meta = papersIndexMetadata('https://hodivo.app');
  assert.equal(meta.alternates?.canonical, 'https://hodivo.app/papers');
  assert.equal(meta.robots, undefined);
});

test('paperHubMetadata sets noindex, follow on empty hub and indexable on populated hub', () => {
  const emptyMeta = paperHubMetadata(
    'upsc-nda',
    {
      examKey: 'upsc-nda',
      examName: null,
      paperCount: 0,
      latestYear: null,
      papers: [],
      jobs: [],
    },
    'https://hodivo.app',
  );
  assert.deepEqual(emptyMeta.robots, { index: false, follow: true });
  assert.equal(
    emptyMeta.alternates?.canonical,
    'https://hodivo.app/papers/upsc-nda',
  );

  const populatedMeta = paperHubMetadata(
    'upsc-nda',
    {
      examKey: 'upsc-nda',
      examName: 'UPSC NDA & NA',
      paperCount: 2,
      latestYear: 2026,
      papers: [],
      jobs: [],
    },
    'https://hodivo.app',
  );
  assert.equal(populatedMeta.robots, undefined);
  assert.equal(
    populatedMeta.alternates?.canonical,
    'https://hodivo.app/papers/upsc-nda',
  );
});

test('paperDetailMetadata sets canonical URL and descriptive title', () => {
  const meta = paperDetailMetadata(
    {
      id: 'p1',
      examKey: 'upsc-nda',
      slug: '2026-nda-1-mathematics',
      examName: 'UPSC NDA & NA',
      title: 'NDA & NA (I) 2026 Mathematics',
      year: 2026,
      stageOrPaper: 'Paper-I Mathematics',
      language: 'English / Hindi',
      questionCount: 120,
      durationMinutes: 150,
      maxMarks: 300,
      questionPaperR2Url:
        'https://files.hodivo.app/papers/upsc-nda/2026/qp.pdf',
      questionPaperOfficialUrl: 'https://www.upsc.gov.in/qp.pdf',
      questionPaperSizeBytes: 1_800_000,
      answerKeyR2Url: 'https://files.hodivo.app/papers/upsc-nda/2026/ak.pdf',
      answerKeyOfficialUrl: 'https://www.upsc.gov.in/ak.pdf',
      answerKeySizeBytes: 380_000,
      answerKeyStatus: 'FINAL',
      previewQuestions: null,
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-02T00:00:00Z',
    },
    'https://hodivo.app',
  );
  assert.equal(
    meta.alternates?.canonical,
    'https://hodivo.app/papers/upsc-nda/2026-nda-1-mathematics',
  );
  assert.match(String(meta.title), /NDA & NA \(I\) 2026 Mathematics/);
  assert.match(
    JSON.stringify(meta.openGraph?.images),
    /2026-nda-1-mathematics\/share-image/,
  );
  assert.deepEqual(meta.twitter?.images, meta.openGraph?.images);
});

test('normalizePreviewQuestions handles arrays of objects or strings safely', () => {
  const parsed = normalizePreviewQuestions([
    { number: 1, prompt: 'Find the derivative of sin(x).', topic: 'Calculus' },
    'What is the capital of India?',
    { prompt: '   ' },
    null,
  ]);
  assert.deepEqual(parsed, [
    { number: 1, prompt: 'Find the derivative of sin(x).', topic: 'Calculus' },
    { number: 2, prompt: 'What is the capital of India?', topic: null },
  ]);
  assert.deepEqual(normalizePreviewQuestions(null), []);
});

test('buildSitemapEntries includes populated paper hubs and papers and excludes empty hubs', () => {
  const entries = buildSitemapEntries([], {
    origin: 'https://hodivo.app',
    paperHubs: [
      {
        examKey: 'upsc-nda',
        examName: 'UPSC NDA & NA',
        paperCount: 2,
        latestYear: 2026,
      },
      {
        examKey: 'empty-exam',
        examName: 'Empty Exam',
        paperCount: 0,
        latestYear: 2026,
      },
    ],
    paperPaths: ['/papers/upsc-nda/2026-nda-1-mathematics'],
  });
  const urls = entries.map((e) => e.url);
  assert.ok(urls.includes('https://hodivo.app/papers'));
  assert.ok(urls.includes('https://hodivo.app/papers/upsc-nda'));
  assert.ok(
    urls.includes('https://hodivo.app/papers/upsc-nda/2026-nda-1-mathematics'),
  );
  assert.ok(!urls.includes('https://hodivo.app/papers/empty-exam'));
});

test('exam hub lookup distinguishes a missing exam, an outage, and a known empty hub', async (t) => {
  const hub = {
    examKey: 'sample-exam',
    examName: 'Sample Exam',
    paperCount: 0,
    latestYear: null,
    papers: [],
    jobs: [],
  };
  let response = new Response(null, { status: 404 });
  t.mock.method(globalThis, 'fetch', async () => response);

  assert.equal(await fetchPaperHub('unknown-exam'), null);
  response = new Response(null, { status: 503 });
  assert.equal(await fetchPaperHub('sample-exam'), undefined);
  response = Response.json(hub);
  assert.deepEqual(await fetchPaperHub('sample-exam'), hub);
});

test('the scrolling PDF viewer shows a page skeleton and warms PDF.js while loading', () => {
  const html = renderToStaticMarkup(
    React.createElement(PdfCanvasViewer, {
      url: 'https://example.gov.in/paper.pdf',
      label: 'Sample question paper',
      inlineOnly: true,
    }),
  );
  assert.match(html, /rel="preload"[^>]*pdf\.min\.js/);
  assert.match(html, /rel="prefetch"[^>]*pdf\.worker\.min\.js/);
  assert.match(html, /role="status"[^>]*>Loading PDF/);
  assert.match(html, /<canvas[^>]*data-pdf-page="1"/);
});

test('PDF viewer opens valid external PDFs in Hodivo without offering off-site navigation', () => {
  const render = (url: string, officialUrl: string) =>
    renderToStaticMarkup(
      React.createElement(PdfCanvasViewer, {
        url,
        officialUrl,
        label: 'Sample question paper',
      }),
    );
  const official = 'https://example.gov.in/paper.pdf';
  const fallback = render('javascript:void(0)', official);
  assert.match(fallback, /data-testid="pdf-canvas-viewer"/);
  assert.match(fallback, /Sign in to download PDF/);
  assert.doesNotMatch(fallback, /Official source/);
  assert.doesNotMatch(fallback, /javascript:|href="https?:|target="_blank"/);
  const hosted = render(
    'http://127.0.0.1:8088/paper.pdf',
    'javascript:void(0)',
  );
  assert.match(hosted, /data-testid="pdf-canvas-viewer"/);
  assert.doesNotMatch(hosted, /javascript:|href="https?:|target="_blank"/);
});

test('paper catalogue search matches exam names, keys and abbreviations', async () => {
  const { matchesPaperHub } =
    await import('../components/papers/paper-hub-search.js');
  const ssc = { examKey: 'ssc-je', examName: 'SSC Junior Engineer (JE)' };
  const gate = {
    examKey: 'gate-me',
    examName: 'GATE Mechanical Engineering (ME)',
  };
  assert.equal(matchesPaperHub(ssc, '  sSc JE '), true);
  assert.equal(matchesPaperHub(gate, 'GATE mech'), true);
  assert.equal(matchesPaperHub(gate, 'ME'), true);
  assert.equal(matchesPaperHub(gate, 'SSC JE'), false);
  assert.equal(matchesPaperHub(gate, '  '), true);
});

test('papers catalogue fetch distinguishes upstream failure from an empty catalogue', async (t) => {
  const { fetchPaperHubs } =
    await import('../components/papers/papers-data.js');
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 503 }),
  );
  assert.deepEqual(await fetchPaperHubs(), { hubs: [], unavailable: true });

  fetch.mock.mockImplementation(async () => Response.json({}));
  assert.deepEqual(await fetchPaperHubs(), { hubs: [], unavailable: true });

  fetch.mock.mockImplementation(async () => Response.json({ hubs: [] }));
  assert.deepEqual(await fetchPaperHubs(), { hubs: [] });
});

test('paper catalogue ranks exact exam matches first and sorts A-Z by visible exam name', async () => {
  const { searchPaperHubs } =
    await import('../components/papers/paper-hub-search.js');
  const hubs = [
    { examKey: 'ssc-je', examName: 'SSC JE' },
    { examKey: 'gate-ee-paper-2', examName: 'GATE EE Paper 2' },
    { examKey: 'gate-ee', examName: 'GATE Electrical Engineering (EE)' },
    { examKey: 'gate-ce', examName: 'GATE Civil Engineering' },
  ].map((hub) => ({ ...hub, latestYear: 2026, paperCount: 2 }));

  assert.deepEqual(
    searchPaperHubs(hubs, '', 'az').map((hub) => hub.examName),
    [
      'GATE Civil Engineering',
      'GATE EE Paper 2',
      'GATE Electrical Engineering (EE)',
      'SSC JE',
    ],
  );
  assert.deepEqual(
    searchPaperHubs(hubs, 'GATE', 'az').map((hub) => hub.examName),
    [
      'GATE Civil Engineering',
      'GATE EE Paper 2',
      'GATE Electrical Engineering (EE)',
    ],
  );
  assert.equal(searchPaperHubs(hubs, 'GATE EE')[0]?.examKey, 'gate-ee');
  assert.equal(searchPaperHubs(hubs, 'GATE EE', 'az')[0]?.examKey, 'gate-ee');
});

test('paper catalogue groups A-Z sorted exams by leading letter', async () => {
  const { groupPaperHubsByLetter } =
    await import('../components/papers/paper-catalogue.js');
  const { searchPaperHubs } =
    await import('../components/papers/paper-hub-search.js');
  const hubs = [
    { examKey: 'ssc-je', examName: 'SSC JE' },
    { examKey: 'gate-ee', examName: 'GATE Electrical Engineering (EE)' },
    { examKey: 'gate-ce', examName: 'GATE Civil Engineering' },
    { examKey: '10th-board', examName: '10th Board' },
  ].map((hub) => ({ ...hub, latestYear: 2026, paperCount: 2 }));

  const sorted = searchPaperHubs(hubs, '', 'az');
  const groups = groupPaperHubsByLetter(sorted);
  assert.deepEqual(
    groups.map((g) => [g.letter, g.hubs.map((h) => h.examName)]),
    [
      ['#', ['10th Board']],
      ['G', ['GATE Civil Engineering', 'GATE Electrical Engineering (EE)']],
      ['S', ['SSC JE']],
    ],
  );
});

test('paper filters intersect year and shift and sort shifts numerically', async () => {
  const { filterPapers } =
    await import('../components/papers/paper-hub-order.js');
  const papers = [
    [2026, 'Shift 10'],
    [2025, 'Shift 1'],
    [2026, 'Shift 2'],
  ].map(([year, shift], index) => ({
    id: String(index),
    slug: String(index),
    examKey: 'rssb-cet',
    examName: 'RSSB CET',
    year: Number(year),
    title: String(shift),
    stageOrPaper: String(shift),
    answerKeyStatus: 'NONE' as const,
  }));

  assert.deepEqual(
    filterPapers(papers, '2026', '').map((paper) => paper.title),
    ['Shift 2', 'Shift 10'],
  );
  assert.equal(filterPapers(papers)[0]?.slug, '2');
  assert.equal(filterPapers(papers, '2025', 'Shift 1')[0]?.slug, '1');
  assert.equal(filterPapers(papers)[0]?.slug, '2');
  assert.equal(filterPapers([])[0], undefined);
  assert.equal(filterPapers(papers, '2025', 'Shift 2').length, 0);
  assert.deepEqual(
    filterPapers(papers, '2026', '', 'shift 2').map((paper) => paper.title),
    ['Shift 2'],
  );
});

test('the free preview can open an answer-key-only paper', () => {
  const paper = {
    id: 'answer-only',
    slug: 'answer-only',
    examKey: 'example',
    examName: 'Example exam',
    title: 'Example paper',
    year: 2026,
    answerKeyReaderUrl: 'https://example.gov.in/answers.pdf',
    answerKeyStatus: 'FINAL' as const,
  };
  const render = (item: typeof paper, guestPreview: boolean) =>
    renderToStaticMarkup(
      React.createElement(PaperReaderTabs, {
        paper: item,
        guestPreview,
      }),
    );

  const answerOnly = render(paper, true);
  assert.match(answerOnly, /aria-label="Example paper answer key"/);
  assert.doesNotMatch(answerOnly, /Download PDF|Question paper/i);
  assert.doesNotMatch(render(paper, false), /data-testid="pdf-canvas-viewer"/);
  assert.equal(render({ ...paper, answerKeyReaderUrl: '' }, false), '');
});

test('official Kerala answer key can be displayed through the local PDF endpoint', () => {
  const html = renderToStaticMarkup(
    React.createElement(PdfCanvasViewer, {
      url: null,
      officialUrl: 'https://lbsedp.lbscentre.in/keys/2024/24034.pdf',
      label: 'Answer key',
    }),
  );
  assert.doesNotMatch(html, /PDF preview is not available yet/);
});

test('official CDN PDFs use the same-origin proxy for inline previews', async (t) => {
  const official =
    'https://cdn-images.prepp.in/public/image/rrb-group-d-2025-question-paper-and-answer-key-pdf-hindi-paper-16-1789370120.pdf';
  const html = renderToStaticMarkup(
    React.createElement(PdfCanvasViewer, {
      url: null,
      officialUrl: official,
      label: 'Question paper',
    }),
  );
  assert.doesNotMatch(html, /PDF preview is not available yet/);
  assert.equal(
    paperPdfProxyUrl(official),
    `/api/papers/official-pdf?url=${encodeURIComponent(official)}`,
  );

  const fetch = t.mock.method(globalThis, 'fetch', async (input: string) =>
    String(input).endsWith('/get-session')
      ? Response.json({ user: { id: 'u' } })
      : new Response('%PDF-1.7', {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        }),
  );
  const allowed = await getOfficialPaperPdf(
    new Request(
      `http://localhost/api/papers/official-pdf?url=${encodeURIComponent(official)}`,
      { headers: { cookie: 's=signed-in' } },
    ),
  );
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(fetch.mock.calls.at(-1)?.arguments[0], official);

  const blocked = await getOfficialPaperPdf(
    new Request(
      'http://localhost/api/papers/official-pdf?url=https%3A%2F%2Fexample.com%2Fevil.pdf',
    ),
  );
  assert.equal(blocked.status, 400);
});

test('public paper previews require sign-in for the download button', () => {
  for (const url of [
    'https://example.gov.in/paper.pdf',
    'https://cdn-images.prepp.in/paper.pdf',
  ]) {
    const html = renderToStaticMarkup(
      React.createElement(PdfCanvasViewer, {
        url,
        label: 'Sample question paper',
        inlineOnly: true,
      }),
    );
    assert.match(html, /<button[^>]*>Sign in to download PDF<\/button>/);
    assert.match(html, /<canvas[^>]*data-pdf-page="1"/);
    assert.doesNotMatch(html, /Download without signing in|<a[^>]*\sdownload=/);
  }
});

test('Kerala PDF endpoint forwards byte ranges and streams the response', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/get-session'))
        return Response.json({ user: { id: 'u' } });
      assert.equal(input, 'https://lbsedp.lbscentre.in/keys/2024/24034.pdf');
      assert.equal(new Headers(init?.headers).get('range'), 'bytes=0-2');
      return new Response('pdf', {
        status: 206,
        headers: {
          'content-type': 'application/pdf',
          'content-range': 'bytes 0-2/3',
        },
      });
    },
  );
  const response = await getKeralaAnswerKey(
    new Request(
      'http://localhost/api/papers/kerala-assistant-2024-answer-key',
      {
        headers: { range: 'bytes=0-2', cookie: 's=signed-in' },
      },
    ),
  );
  assert.equal(
    fetch.mock.calls.at(-1)?.arguments[1]?.headers &&
      new Headers(fetch.mock.calls.at(-1)!.arguments[1]!.headers).get('range'),
    'bytes=0-2',
  );
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 0-2/3');
  assert.equal(await response.text(), 'pdf');
});

test('direct reader PDF URLs take precedence over legacy hosted and proxy paths', () => {
  const legacyOfficial = 'https://cdn-images.prepp.in/paper.pdf';
  const hosted = 'https://files.hodivo.app/papers/legacy.pdf';
  const reader = 'https://cdn.example.org/document/123';
  assert.equal(paperReaderPdfUrl(reader, hosted, legacyOfficial), reader);
  assert.equal(
    paperReaderPdfUrl(legacyOfficial, hosted, legacyOfficial),
    paperPdfProxyUrl(legacyOfficial),
  );
  assert.equal(paperReaderPdfUrl(undefined, hosted, legacyOfficial), hosted);
  assert.equal(paperReaderPdfUrl(null, null, 'https://jkssb.nic.in/'), null);
  assert.equal(
    paperReaderPdfUrl(undefined, null, legacyOfficial),
    paperPdfProxyUrl(legacyOfficial),
  );
});

test('approved government PDFs use the same proxy for saved and legacy references', () => {
  for (const pdf of [
    'https://jkssb.nic.in/Pdf/JUNIOR%20ENGINEER%20(SKILL%20DEVELOPMENT).pdf',
    'https://jkhighcourt.nic.in/upload/notices/C%20SERIES.pdf',
  ]) {
    const proxy = `/api/papers/official-pdf?url=${encodeURIComponent(pdf)}`;
    assert.equal(paperReaderPdfUrl(pdf, null, new URL(pdf).origin), proxy);
    assert.equal(paperReaderPdfUrl(null, null, pdf), proxy);
  }
  assert.equal(paperPdfProxyUrl('https://jkssb.nic.in:8443/paper.pdf'), null);
});

test('signed PDF proxy supports arbitrary external CDNs including R2, and blocking SSRF', async (t) => {
  const {
    signPaperPdfProxyUrl,
    verifySignedPaperPdfUrl,
    withSignedPaperReaderUrls,
  } = await import('../components/papers/paper-pdf-proxy.js');

  const externalPdf =
    'https://blogmedia.testbook.com/blog/wp-content/uploads/2021/05/ap-police-constable-prelims-6-jan-2016-b4a0b9a7.pdf';
  const arbitraryCdn = 'https://cdn.any-future-board.example/docs/paper?id=42';
  const r2Pdf = 'https://files.hodivo.app/papers/ssc-gd/2025.pdf';

  assert.ok(signPaperPdfProxyUrl(r2Pdf));
  assert.equal(signPaperPdfProxyUrl('https://jkssb.nic.in/'), null);
  assert.equal(signPaperPdfProxyUrl('http://cdn.example.com/a.pdf'), null);
  assert.equal(signPaperPdfProxyUrl('https://127.0.0.1/secret.pdf'), null);
  assert.equal(signPaperPdfProxyUrl('https://169.254.169.254/latest'), null);
  assert.equal(signPaperPdfProxyUrl('https://localhost/a.pdf'), null);
  assert.equal(signPaperPdfProxyUrl('https://localhost./a.pdf'), null);

  const signedExternal = signPaperPdfProxyUrl(externalPdf);
  assert.ok(signedExternal?.startsWith('/api/papers/official-pdf?url='));
  assert.equal(
    paperReaderPdfUrl(signedExternal, null, externalPdf),
    signedExternal,
  );

  const signedFromReader = withSignedPaperReaderUrls({
    id: 'p0',
    examKey: 'ap-police-constable',
    slug: 'reader-cdn-paper',
    examName: 'AP Police Constable',
    title: 'Reader CDN Paper',
    year: 2026,
    questionPaperReaderUrl: arbitraryCdn,
    answerKeyStatus: 'NONE',
  });
  assert.ok(
    signedFromReader.questionPaperReaderUrl?.startsWith(
      '/api/papers/official-pdf?url=',
    ),
  );

  const signedArbitrary = signPaperPdfProxyUrl(arbitraryCdn);
  assert.ok(signedArbitrary?.startsWith('/api/papers/official-pdf?url='));
  const parsed = new URL(`http://localhost${signedArbitrary}`);
  assert.equal(
    verifySignedPaperPdfUrl(
      parsed.searchParams.get('url'),
      parsed.searchParams.get('sig'),
    ),
    arbitraryCdn,
  );
  assert.equal(
    verifySignedPaperPdfUrl(parsed.searchParams.get('url'), 'tampered'),
    null,
  );

  const signedPaper = withSignedPaperReaderUrls({
    id: 'p1',
    examKey: 'ap-police-constable',
    slug: 'ap-police-constable-prelims-06-jan-2016-paper-2-pdf',
    examName: 'AP Police Constable',
    title: 'AP Police Constable 6 Jan 2016 Prelims Question Paper PDF',
    year: 2016,
    questionPaperR2Url: null,
    questionPaperOfficialUrl: externalPdf,
    answerKeyR2Url: r2Pdf,
    answerKeyOfficialUrl: null,
    answerKeyStatus: 'NONE',
  });
  assert.equal(signedPaper.questionPaperReaderUrl, signedExternal);
  assert.equal(
    signedPaper.answerKeyReaderUrl,
    `${signPaperPdfProxyUrl(r2Pdf)}&cdn=1`,
  );
  assert.equal(signedPaper.questionPaperOfficialUrl, null);

  t.mock.method(globalThis, 'fetch', async (input: string) =>
    String(input).endsWith('/get-session')
      ? Response.json({ user: { id: 'u' } })
      : new Response('%PDF-1.7', {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        }),
  );
  const ok = await getOfficialPaperPdf(
    new Request(`http://localhost${signedExternal}`, {
      headers: { cookie: 's=signed-in' },
    }),
  );
  assert.equal(ok.status, 200);

  const forged = await getOfficialPaperPdf(
    new Request(
      `http://localhost/api/papers/official-pdf?url=${encodeURIComponent(externalPdf)}&sig=forged`,
    ),
  );
  assert.equal(forged.status, 400);
});

test('the reader never sends the visitor to the source site', () => {
  const officialUrl = 'https://jkssb.nic.in/';
  const html = renderToStaticMarkup(
    React.createElement(PdfCanvasViewer, {
      url: null,
      officialUrl,
      label: 'Sample question paper',
      inlineOnly: true,
    }),
  );
  assert.match(html, /PDF preview is not available yet/);
  assert.doesNotMatch(html, /href=|Open official source/);
  assert.doesNotMatch(html, /<canvas|pdf\.min\.js/);
});

test('the official PDF proxy rejects HTML upstream responses', async (t) => {
  const source = 'https://jkhighcourt.nic.in/paper.pdf';
  t.mock.method(globalThis, 'fetch', async (input: string) =>
    String(input).endsWith('/get-session')
      ? Response.json({ user: { id: 'u' } })
      : new Response('<html></html>', {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
  );
  const result = await getOfficialPaperPdf(
    new Request(
      `http://localhost/api/papers/official-pdf?url=${encodeURIComponent(source)}`,
      { headers: { cookie: 's=signed-in' } },
    ),
  );
  assert.equal(result.status, 502);
  assert.equal(await result.text(), 'PDF unavailable');
});

test('paperDetailMetadata avoids duplicating Question Paper, Answer Key, or year in fallback titles', () => {
  const meta = paperDetailMetadata({
    id: 'p2',
    examKey: 'clat-ug',
    slug: '2027-clat-ug-question-paper-answer-key',
    examName: 'CLAT UG',
    title: 'CLAT UG 2027 – Question Paper with Answer Key',
    year: 2027,
    stageOrPaper: 'Undergraduate',
    language: 'English',
    questionCount: 120,
    durationMinutes: 120,
    maxMarks: 120,
    questionPaperR2Url: null,
    questionPaperOfficialUrl: 'https://consortiumofnlus.ac.in/clat-2027.pdf',
    questionPaperSizeBytes: null,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: null,
    answerKeySizeBytes: null,
    answerKeyStatus: 'PROVISIONAL',
    previewQuestions: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  });
  assert.equal(meta.title, 'CLAT UG 2027 – Question Paper with Answer Key');

  const withSeo = paperDetailMetadata({
    id: 'p3',
    examKey: 'clat-ug',
    slug: '2027-clat-ug-question-paper-answer-key',
    examName: 'CLAT UG',
    title: 'CLAT UG 2027 – Question Paper with Answer Key',
    seoTitle: 'CLAT UG 2027 Question Paper & Answer Key PDF',
    year: 2027,
    stageOrPaper: 'Undergraduate',
    language: 'English',
    questionCount: 120,
    durationMinutes: 120,
    maxMarks: 120,
    questionPaperR2Url: null,
    questionPaperOfficialUrl: 'https://consortiumofnlus.ac.in/clat-2027.pdf',
    questionPaperSizeBytes: null,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: null,
    answerKeySizeBytes: null,
    answerKeyStatus: 'PROVISIONAL',
    previewQuestions: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  });
  assert.equal(withSeo.title, 'CLAT UG 2027 Question Paper & Answer Key PDF');
});

test('paperDetailMetadata builds clean descriptions without duplicates or wrong paper claims', () => {
  const answerKeyOnly = paperDetailMetadata({
    id: 'p4',
    examKey: 'cbse-ctet',
    slug: 'ctet-feb-2026-paper-1-final-answer-key-01-mar-2026-pdf',
    examName: 'Central Teacher Eligibility Test (CTET)',
    title:
      'CBSE CTET Feb-2026 Official Final Answer Key PDF — Paper I (01 Mar 2026 Shift)',
    year: 2026,
    stageOrPaper: 'Paper I',
    language: 'English / Hindi',
    questionCount: null,
    durationMinutes: null,
    maxMarks: null,
    questionPaperR2Url: null,
    questionPaperOfficialUrl: null,
    questionPaperSizeBytes: null,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: 'https://ctet.nic.in/final-key.pdf',
    answerKeySizeBytes: null,
    answerKeyStatus: 'FINAL',
    previewQuestions: null,
    createdAt: '2026-03-02T00:00:00Z',
    updatedAt: '2026-03-02T00:00:00Z',
  });
  assert.doesNotMatch(
    String(answerKeyOnly.description),
    /official question paper/i,
  );
  assert.doesNotMatch(
    String(answerKeyOnly.description),
    /final answer key.*final answer key/i,
  );
  assert.doesNotMatch(String(answerKeyOnly.description), /CTET\), 2026\)/);
  assert.equal(
    answerKeyOnly.description,
    'Read CBSE CTET Feb-2026 Official Final Answer Key PDF — Paper I (01 Mar 2026 Shift) with fast mobile PDF preview.',
  );

  const pendingKey = paperDetailMetadata({
    id: 'p5',
    examKey: 'ssc-cgl',
    slug: 'ssc-cgl-2025-tier-1',
    examName: 'SSC CGL',
    title: 'SSC CGL Tier-I Shift 1',
    year: 2025,
    stageOrPaper: 'Tier-I',
    language: 'English / Hindi',
    questionCount: 100,
    durationMinutes: 60,
    maxMarks: 200,
    questionPaperR2Url: null,
    questionPaperOfficialUrl: 'https://ssc.gov.in/qp.pdf',
    questionPaperSizeBytes: null,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: null,
    answerKeySizeBytes: null,
    answerKeyStatus: 'NONE',
    previewQuestions: null,
    createdAt: '2025-10-01T00:00:00Z',
    updatedAt: '2025-10-01T00:00:00Z',
  });
  assert.equal(
    pendingKey.description,
    'Read SSC CGL Tier-I Shift 1 (2025) official question paper with fast mobile PDF preview. Answer key pending.',
  );

  const clatBoth = paperDetailMetadata({
    id: 'p6',
    examKey: 'clat-ug',
    slug: '2027-clat-ug-question-paper-answer-key',
    examName: 'CLAT UG',
    title: 'CLAT UG 2027 – Question Paper with Answer Key',
    year: 2027,
    stageOrPaper: 'Undergraduate',
    language: 'English',
    questionCount: 120,
    durationMinutes: 120,
    maxMarks: 120,
    questionPaperR2Url: null,
    questionPaperOfficialUrl: 'https://consortiumofnlus.ac.in/clat-2027.pdf',
    questionPaperSizeBytes: null,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: null,
    answerKeySizeBytes: null,
    answerKeyStatus: 'PROVISIONAL',
    previewQuestions: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  });
  assert.equal(
    clatBoth.description,
    'Read CLAT UG 2027 – Question Paper with Answer Key with fast mobile PDF preview.',
  );
});

test('paper catalogue, hub, and detail pages separate Google AdSense and Hodivo Direct slots', async () => {
  const [catalogue, hub, detail] = await Promise.all([
    readFile(
      new URL('../components/papers/paper-catalogue.tsx', import.meta.url),
      'utf8',
    ),
    readFile(
      new URL('../components/papers/paper-hub-catalogue.tsx', import.meta.url),
      'utf8',
    ),
    readFile(
      new URL('../app/papers/[examKey]/[paperSlug]/page.tsx', import.meta.url),
      'utf8',
    ),
  ]);

  assert.match(catalogue, /placement="paper-catalogue"/);
  assert.match(catalogue, /slotId=\{PAPERS_AD_SLOT\}/);
  assert.match(catalogue, /placement="paper-catalogue-promo"/);
  assert.match(catalogue, /houseAd/);

  assert.match(hub, /index === 5 \|\| index === 10/);
  assert.match(hub, /slotId=\{PAPERS_AD_SLOT\}/);
  assert.match(hub, /houseAd=\{index === 10\}/);
  assert.match(hub, /placement="paper-hub-promo"/);

  assert.match(
    detail,
    /className=\{styles\.adBuffer\}>\s*<DisplayAdPlacement placement="paper-detail" slotId=\{PAPERS_AD_SLOT\} \/>/,
  );
  assert.match(
    detail,
    /className=\{styles\.adBuffer\}>\s*<DisplayAdPlacement placement="paper-detail-promo" \/>/,
  );
});
