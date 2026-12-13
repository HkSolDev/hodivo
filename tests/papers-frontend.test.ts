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
    await import('../components/papers/paper-hub-catalogue.js');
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
  assert.equal(filterPapers(papers, '2025', 'Shift 1').length, 1);
  assert.equal(filterPapers(papers, '2025', 'Shift 2').length, 0);
  assert.deepEqual(
    filterPapers(papers, '2026', '', 'shift 2').map((paper) => paper.title),
    ['Shift 2'],
  );
});
