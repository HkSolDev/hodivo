import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PdfCanvasViewer } from '../components/papers/pdf-canvas-viewer.js';
import {
  fetchPaperHub,
  paperHubMetadata,
  paperDetailMetadata,
  papersIndexMetadata,
  normalizePreviewQuestions,
  PDF_VIEWER_LOAD_OPTIONS,
} from '../components/papers/papers-data.js';
import { buildSitemapEntries } from '../app/sitemap.js';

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

test('PDF viewer rejects unsafe sources and keeps a valid official fallback', () => {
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
  assert.match(fallback, /href="https:\/\/example\.gov\.in\/paper\.pdf"/);
  assert.match(fallback, /rel="noopener noreferrer"/);
  assert.doesNotMatch(fallback, /javascript:|<canvas/);
  const hosted = render(
    'http://127.0.0.1:8088/paper.pdf',
    'javascript:void(0)',
  );
  assert.match(hosted, /href="http:\/\/127\.0\.0\.1:8088\/paper\.pdf"/);
  assert.match(hosted, /rel="noopener noreferrer"/);
  assert.doesNotMatch(hosted, /javascript:/);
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

test('GATE Civil hub renders a crawlable link to the NHPC Civil job, not on other hubs', async (t) => {
  const path = '/jobs/nhpc-trainee-engineer-recruitment-2026-via-gate-2025-2026-mof13phx';
  const { default: PaperExamHubPage } = await import('../app/papers/[examKey]/page.js');
  for (const examKey of ['gate-civil-ce', 'gate-electrical-ee']) {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({
        examKey,
        examName: examKey,
        paperCount: 1,
        latestYear: 2026,
        jobs: [],
        papers: [{ id: 'test', examKey, slug: 'sample-paper', title: 'Sample paper', year: 2026 }],
      }),
    );
    try {
      const html = renderToStaticMarkup(await PaperExamHubPage({ params: Promise.resolve({ examKey }) }));
      assert.equal(html.includes('href="' + path + '"'), examKey === 'gate-civil-ce');
    } finally {
      fetchMock.mock.restore();
    }
  }
});
