// The paper page answers "can I still apply?" before showing the paper.
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import PaperDetailPage from '../app/papers/[examKey]/[paperSlug]/page';
import {
  officialCutoffs,
  languageName,
  jobSummary,
  pickLinkedJob,
} from '../components/papers/paper-page-data';

const now = new Date('2026-12-29T06:00:00Z');
const job = (id: string, applicationLastDate: string | null) => ({
  id,
  slug: `${id}-slug`,
  postName: `${id} post`,
  applicationLastDate,
  vacancies: null,
  educationRequired: null,
  source: { name: 'Board' },
});

test('an open job beats an undated one, which beats a closed one', () => {
  const closed = job('closed', '2026-01-01');
  const undated = job('undated', null);
  const open = job('open', '2026-12-29');
  assert.equal(pickLinkedJob([closed, undated, open], now)?.job.id, 'open');
  assert.equal(pickLinkedJob([closed, open], now)?.closed, false);
  assert.equal(pickLinkedJob([closed, undated], now)?.job.id, 'undated');
  assert.equal(pickLinkedJob([closed], now)?.closed, true);
  assert.equal(pickLinkedJob([], now), null);
});

test('only cutoffs marked official and carrying a source are shown', () => {
  const official = {
    isOfficial: true,
    sourceUrl: 'https://board.gov.in/cutoff.pdf',
    cutoffs: { UR: 70 },
  };
  assert.deepEqual(
    officialCutoffs([
      official,
      { ...official, isOfficial: false },
      { ...official, sourceUrl: null },
      { ...official, cutoffs: {} },
    ]),
    [official],
  );
  assert.deepEqual(officialCutoffs(undefined), []);
});

test('the page lists job, cutoff, paper, facts, papers, practice, then ads', async (t) => {
  const paper = (slug: string) => ({
    id: slug,
    examKey: 'gate-ee',
    slug,
    examName: 'GATE EE',
    title: `Title ${slug}`,
    year: 2025,
    stageOrPaper: 'Paper 1',
    answerKeyStatus: 'NONE',
    questionPaperR2Url: 'https://files.example.com/paper.pdf',
  });
  const linked = job('linked', '2099-01-01');
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const path = new URL(input).pathname;
    if (path === '/api/papers/gate-ee')
      return Response.json({
        papers: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map(paper),
        jobs: [linked],
      });
    if (path === '/api/jobs/linked')
      return Response.json({
        ...linked,
        reviewedDetails: {
          historical_cutoffs: [
            {
              isOfficial: true,
              sourceUrl: 'https://board.gov.in/cutoff.pdf',
              cutoffs: { UR: 70 },
            },
          ],
        },
      });
    if (path === '/api/mock-tests/gate-ee')
      return Response.json({ sourcePapers: [{ setSlug: '2025' }] });
    if (path === '/api/prep/government')
      return Response.json({
        courses: [
          { id: 'in-gate', family: 'gate', exam: null, branch: 'electrical' },
        ],
      });
    if (path === '/api/prep/government/in-gate')
      return Response.json({ paperExamKey: 'gate-ee' });
    return Response.json({ paper: paper('p1'), jobs: [] });
  });

  const html = renderToStaticMarkup(
    await PaperDetailPage({
      params: Promise.resolve({ examKey: 'gate-ee', paperSlug: 'p1' }),
    }),
  );
  const order = [
    'href="/jobs/linked-slug"',
    'Previous cutoffs',
    'pdf-canvas-viewer',
    'About this paper',
    'href="/papers/gate-ee/p2"',
    'href="/mock-tests/gate-ee"',
    'data-community-prompt',
  ].map((marker) => html.indexOf(marker));
  assert.ok(!order.includes(-1), String(order));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.match(html, /Apply by /);
  assert.match(html, /href="\/prepare\/government\/gate\/electrical"/);
  assert.doesNotMatch(html, /<dt>Stage<\/dt>/);
  assert.match(html, /href="\/papers\/gate-ee\/p7"/);
  assert.doesNotMatch(html, /href="\/papers\/gate-ee\/p8"/);
  assert.doesNotMatch(html, /<dt>Questions<\/dt>/);
  // The job shown on top is not listed a second time.
  assert.equal(html.split('linked post').length - 1, 1);
});

test('language codes read as names', () => {
  assert.equal(languageName('en'), 'English');
  assert.equal(languageName('Hindi, English'), 'Hindi, English');
});

test('the job summary never guesses a missing fact', () => {
  assert.equal(
    jobSummary({ vacancies: 1200, maxAge: 30 } as never, null, false),
    '1,200 vacancies · Age: Up to 30 years · Last date not specified',
  );
  assert.equal(
    jobSummary({} as never, '8 Nov 2026', true),
    'Closed 8 Nov 2026',
  );
});
